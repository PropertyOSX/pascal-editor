import { describe, expect, test } from 'bun:test'
import { TV_WALL } from './fixtures/features'
import { acceptManifestPage, catalogueOrigin, fetchStudioCatalogue } from './studio-catalogue'

const ORIGIN = 'https://cocoon.example.com'
const asset = (id: string, host = ORIGIN) => ({
  id,
  name: id,
  category: 'furniture',
  src: `${host}/api/catalogue/files/${id}`,
  thumbnail: `${host}/api/catalogue/files/${id}-t`,
  dimensions: [1, 1, 1],
})
const material = (id: string, map = `${ORIGIN}/api/catalogue/files/${id}`) => ({
  id,
  label: id,
  category: 'plaster',
  surfaces: ['wall'],
  preset: { maps: { map } },
})

describe('the Cocoon address', () => {
  test('is used only when it is an https address, and reduced to its origin', () => {
    expect(catalogueOrigin(undefined)).toBeNull()
    expect(catalogueOrigin('')).toBeNull()
    expect(catalogueOrigin('http://cocoon.example.com')).toBeNull()
    expect(catalogueOrigin('not a url')).toBeNull()
    expect(catalogueOrigin('https://user:pw@cocoon.example.com')).toBeNull()
    expect(catalogueOrigin('https://cocoon.example.com/admin/')).toBe(ORIGIN)
  })
})

describe('a manifest page', () => {
  test('keeps items served from Cocoon and drops everything else', () => {
    const page = acceptManifestPage(
      {
        version: 1,
        assets: [asset('good'), asset('elsewhere', 'https://evil.example.com'), { id: 'bare' }],
        materials: [material('plaster'), material('stolen', 'https://evil.example.com/x.png')],
        next: null,
      },
      ORIGIN,
    )
    expect(page.assets.map((a) => a.id)).toEqual(['good'])
    expect(page.materials.map((m) => m.id)).toEqual(['plaster'])
  })

  test('refuses a page in an unknown format', () => {
    expect(() => acceptManifestPage({ version: 2 }, ORIGIN)).toThrow()
    expect(() => acceptManifestPage('nope', ORIGIN)).toThrow()
  })

  test('refuses items with unusable sizes', () => {
    const flat = { ...asset('flat'), dimensions: [1, 0, 1] }
    expect(acceptManifestPage({ version: 1, assets: [flat] }, ORIGIN).assets).toEqual([])
  })
})

describe('fetching the whole catalogue', () => {
  const pages: Record<string, unknown> = {
    first: { version: 1, assets: [asset('a')], materials: [], next: 'a' },
    second: { version: 1, assets: [asset('b')], materials: [material('m')], next: null },
  }
  const fetcher = async (url: string) => ({
    ok: true,
    json: async () => (url.includes('after=a') ? pages.second : pages.first),
  })

  test('follows the pages to the end, asking for the decoratus brand', async () => {
    const asked: string[] = []
    const result = await fetchStudioCatalogue(ORIGIN, async (url) => {
      asked.push(url)
      return fetcher(url)
    })
    expect(result.assets.map((a) => a.id)).toEqual(['a', 'b'])
    expect(result.materials.map((m) => m.id)).toEqual(['m'])
    expect(asked[0]).toContain('brand=decoratus')
    expect(asked.filter((url) => url.includes('/manifest?'))).toHaveLength(2)
  })

  test('brings the features and styles it can use, and none when Cocoon does not publish them yet', async () => {
    const lists: Record<string, unknown> = {
      features: { version: 1, features: [TV_WALL, { ...TV_WALL, recipe: null }], next: null },
      styles: { version: 1, styles: [{ id: 's', code: 'warm', name: 'Warm' }, {}], next: null },
    }
    const from = (ready: boolean) =>
      fetchStudioCatalogue(ORIGIN, async (url) => {
        const key = /catalogue\/(features|styles)\?/.exec(url)?.[1]
        if (!key) return fetcher(url)
        return { ok: ready, json: async () => lists[key] }
      })
    const full = await from(true)
    expect(full.features.map((one) => one.id)).toEqual(['feature-tv-wall'])
    expect(full.styles.map((one) => one.code)).toEqual(['warm'])
    expect(await from(false)).toMatchObject({ features: [], styles: [] })
  })

  test('gives up when Cocoon answers with an error', async () => {
    await expect(
      fetchStudioCatalogue(ORIGIN, async () => ({ ok: false, json: async () => ({}) })),
    ).rejects.toThrow()
  })

  test('stops a catalogue that never ends', async () => {
    let calls = 0
    await fetchStudioCatalogue(ORIGIN, async (url) => {
      if (url.includes('/manifest?')) calls++
      return { ok: true, json: async () => ({ version: 1, assets: [], materials: [], next: 'x' }) }
    })
    expect(calls).toBe(20)
  })
})
