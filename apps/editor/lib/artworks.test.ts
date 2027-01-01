import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { randomBytes } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { SQL } from 'bun'
import { GET as file } from '../app/api/designs/[id]/[file]/route'
import { DELETE, POST as make } from '../app/api/designs/[id]/route'
import { POST as create, GET as list } from '../app/api/designs/route'
import { GET as renderFile } from '../app/api/renders/[id]/[file]/route'
import { DELETE as deleteRender } from '../app/api/renders/[id]/route'
import { gateRequest } from '../proxy'
import { STAFF_ARTWORKS_TTL, staffArtworksCookie, staffArtworksWorkspace } from './artwork-access'
import { postgresArtworks, SCHEMA } from './artwork-store'
import { customerDataDir, customerPrincipal, issueCustomerSession } from './decoratus-customer-auth'
import type { Artwork } from './maker-layout'

const KEY = randomBytes(32).toString('hex')
const cookieFor = (who: string) => `propertyos_customer_test=${issueCustomerSession(who, KEY)}`
const request = (path: string, cookie = '', init: RequestInit = {}) =>
  new Request(`https://studio.example${path}`, { ...init, headers: { cookie } })
const run = randomBytes(6).toString('hex')
const anna = cookieFor(`anna-${run}`)
const ben = cookieFor(`ben-${run}`)
const spec = {
  sceneId: 'room-1',
  wall: 0,
  place: { x: 0, y: 0 },
  area: { w: 3, h: 2.4 },
  holes: [],
  crop: { x: 0, y: 0, w: 1, h: 0.9 },
  styles: ['tiles'],
  tile: { w: 300, h: 300, grout: 3, colour: '#ffffff' },
  mosaic: { size: 20, grout: 2, colours: 12, colour: '#ffffff' },
}
const params = <T>(value: T) => ({ params: Promise.resolve(value) })

const realFetch = globalThis.fetch
const env = { ...process.env }
let asked: string[] = []
beforeAll(() => {
  process.env.PROPERTYOS_TEST_SSO_KEY = KEY
  process.env.PHOTO_RENDER_URL = 'https://maker.example'
  process.env.PHOTO_RENDER_KEY = 'k'.repeat(40)
  delete process.env.PROPERTYOS_DATABASE_URL
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    asked.push(`${init?.method ?? 'GET'} ${url.pathname}`)
    if (url.hostname.endsWith('.amazonaws.com')) return new Response('jpeg')
    if (url.pathname.includes('/file/') || url.pathname.startsWith('/renders/'))
      return new Response(null, {
        status: 302,
        headers: { location: 'https://b.s3.eu-west-2.amazonaws.com/x' },
      })
    if (init?.method === 'GET')
      return Response.json({
        state: 'ready',
        result: {
          quality: 'good',
          enlarged: true,
          styles: { tiles: { file: 'tiles.zip', bytes: 1 } },
        },
      })
    return Response.json({ uploadUrl: 'https://b.s3.eu-west-2.amazonaws.com/up' })
  }) as typeof fetch
})
beforeEach(() => {
  asked = []
})
afterAll(async () => {
  globalThis.fetch = realFetch
  process.env = env
  for (const cookie of [anna, ben]) {
    const account = customerPrincipal(request('/', cookie), {
      PROPERTYOS_TEST_SSO_KEY: KEY,
    } as never)
    if (account) await rm(customerDataDir(account), { recursive: true, force: true })
  }
})

const picture = { name: 'Sea', type: 'image/jpeg', bytes: 1000, confirmed: true }
async function artwork(cookie: string) {
  const made = await create(
    request('/api/designs', cookie, { method: 'POST', body: JSON.stringify(picture) }),
  )
  const { id } = (await made.json()) as { id: string }
  await make(
    request(`/api/designs/${id}`, cookie, { method: 'POST', body: JSON.stringify(spec) }),
    params({ id }),
  )
  return id
}
const listed = async (path: string, cookie: string) =>
  ((await (await list(request(path, cookie))).json()) as { artworks: Artwork[] }).artworks

describe("a customer's artworks", () => {
  test('are theirs: another customer can neither see, open, reuse nor delete them', async () => {
    const id = await artwork(anna)
    expect((await listed('/api/designs', anna)).map((d) => [d.id, d.state])).toContainEqual([
      id,
      'ready',
    ])
    expect(await listed('/api/designs', ben)).toEqual([])
    const open = (cookie: string, name: string) =>
      file(request(`/api/designs/${id}/${name}`, cookie), params({ id, file: name }))
    expect((await open(anna, 'preview-tiles.jpg')).status).toBe(200)
    expect((await open(ben, 'preview-tiles.jpg')).status).toBe(404)
    expect((await open('', 'preview-tiles.jpg')).status).toBe(404)
    const reuse = await create(
      request('/api/designs', ben, {
        method: 'POST',
        body: JSON.stringify({ name: 'x', from: id }),
      }),
    )
    expect(reuse.status).toBe(404)
    expect((await DELETE(request(`/api/designs/${id}`, ben), params({ id }))).status).toBe(404)
  })

  test('are made once, and only with the customer confirming the picture is theirs', async () => {
    const id = await artwork(anna)
    const again = await make(
      request(`/api/designs/${id}`, anna, { method: 'POST', body: JSON.stringify(spec) }),
      params({ id }),
    )
    expect(again.status).toBe(404)
    const { confirmed: _, ...unconfirmed } = picture
    const refused = await create(
      request('/api/designs', anna, { method: 'POST', body: JSON.stringify(unconfirmed) }),
    )
    expect(refused.status).toBe(400)
  })

  test('open for the back office, who alone get the files to print from', async () => {
    const id = await artwork(anna)
    const annaId = customerPrincipal(request('/', anna))!
    const benId = customerPrincipal(request('/', ben))!
    const staff = staffArtworksCookie(annaId, KEY).split(';')[0]!
    const other = staffArtworksCookie(benId, KEY).split(';')[0]!
    const get = (cookie: string) =>
      file(
        request(`/api/designs/${id}/tiles.zip?staff=1`, cookie),
        params({ id, file: 'tiles.zip' }),
      )
    expect((await get(staff)).status).toBe(302)
    expect((await get(other)).status).toBe(404)
    expect((await get(anna)).status).toBe(404)
    // Staff signed in as a customer themselves still see the customer they opened.
    expect((await listed('/api/designs?staff=1', `${ben}; ${staff}`)).map((d) => d.id)).toContain(
      id,
    )
  })
})

test("finished 3D rooms are looked up in the reader's own folder only", async () => {
  const id = `1800000000.walkthrough.room-1.${'j'.repeat(22)}`
  const annaId = customerPrincipal(request('/', anna))!
  const benId = customerPrincipal(request('/', ben))!
  const staff = staffArtworksCookie(annaId, KEY).split(';')[0]!
  const open = async (cookie: string, query = '') => {
    asked = []
    const reply = await renderFile(
      request(`/api/renders/${id}/page${query}`, cookie),
      params({ id, file: 'page' }),
    )
    return [reply.status, asked[0] ?? '']
  }
  expect(await open(anna)).toEqual([302, `GET /renders/${annaId}/${id}/page`])
  expect(await open(ben)).toEqual([302, `GET /renders/${benId}/${id}/page`])
  expect(await open(staff, '?staff=1')).toEqual([302, `GET /renders/${annaId}/${id}/page`])
  expect(await open('')).toEqual([404, ''])
  expect((await deleteRender(request(`/api/renders/${id}`, staff), params({ id }))).status).toBe(
    401,
  )
})

test('the staff cookie runs out and cannot be altered', () => {
  const workspace = 'a'.repeat(64)
  const now = 1_800_000_000
  const cookie = staffArtworksCookie(workspace, KEY, now).split(';')[0]!
  const read = (value: string, at: number) =>
    staffArtworksWorkspace(request('/', value), { PROPERTYOS_TEST_SSO_KEY: KEY } as never, at)
  expect(read(cookie, now + 10)).toBe(workspace)
  expect(read(cookie, now + STAFF_ARTWORKS_TTL + 1)).toBeNull()
  expect(read(cookie.replace('a', 'b'), now + 10)).toBeNull()
  expect(read(cookie.replace('=a', '=b'), now + 10)).toBeNull()
})

test('the gate lets a customer reach their artworks and nothing beside them', () => {
  const id = 'design-00000000-0000-4000-8000-000000000000'
  const gate = (path: string, method = 'GET') =>
    gateRequest(request(path, anna, { method }))?.status
  expect(gate('/api/designs')).toBeUndefined()
  expect(gate(`/api/designs/${id}/preview-mural.jpg`)).toBeUndefined()
  expect(gate(`/api/designs/${id}`, 'DELETE')).toBeUndefined()
  expect(gate(`/api/designs/${id}`, 'PUT')).toBe(403)
  expect(gate('/api/renders')).toBeUndefined()
  expect(gate('/api/renders', 'DELETE')).toBe(403)
})

const url = process.env.TEST_DATABASE_URL
test.skipIf(!url)('records are kept per customer in the database', async () => {
  const sql = new SQL(url as string)
  const pool = {
    query: async (text: string, values?: unknown[]) => ({
      rows: (await sql.unsafe(text, values as never[])) as never,
    }),
  }
  await pool.query(SCHEMA)
  const [one, two] = ['1', '2'].map((c) => postgresArtworks(pool, c.repeat(64)))
  const record: Artwork = {
    id: 'design-1',
    name: 'Sea',
    state: 'making',
    spec: null,
    result: null,
    confirmedAt: 'now',
    createdAt: '2026-12-28T00:00:00Z',
  }
  await one!.put(record)
  await one!.put({ ...record, state: 'ready' })
  expect(await one!.list()).toEqual([{ ...record, state: 'ready' }])
  expect(await two!.get('design-1')).toBeNull()
  await two!.remove('design-1')
  await one!.logAccess('list', null)
  expect(await one!.get('design-1')).not.toBeNull()
  await one!.remove('design-1')
  expect(await one!.list()).toEqual([])
  await sql.close()
})
