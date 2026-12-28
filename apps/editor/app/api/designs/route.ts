import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { customerPrincipal } from '@/lib/decoratus-customer-auth'
import { designReaders } from '@/lib/design-access'
import { DesignServiceError, designService, refreshed } from '@/lib/design-service'
import { designStoreFor } from '@/lib/design-store'
import type { Design } from '@/lib/maker-layout'
import { json, problem } from './reply'

export const dynamic = 'force-dynamic'

const MAX_DESIGNS = 40
const ABANDONED_MS = 24 * 60 * 60_000
const name = z.string().trim().min(1).max(80)
const newDesign = z.union([
  z.object({
    name,
    type: z.enum(['image/jpeg', 'image/png', 'image/webp']),
    bytes: z
      .number()
      .int()
      .positive()
      .max(40 * 1024 * 1024),
    confirmed: z.literal(true),
  }),
  z.object({ name, from: z.string().regex(/^design-[a-f0-9-]{36}$/) }),
])

export async function GET(request: Request) {
  const reader = designReaders(request)[0]
  if (!reader) return json({ error: 'Please sign in again.' }, 401)
  try {
    const store = await designStoreFor(reader.workspace)
    if (reader.staff) await store.logAccess('list', null)
    const designs: Design[] = []
    for (const design of await store.list()) {
      if (design.state === 'uploading') {
        // Never finished: tidy it away once it is certain nobody is still sending the picture.
        if (Date.now() - Date.parse(design.createdAt) > ABANDONED_MS) {
          await designService.remove(reader.workspace, design.id)
          await store.remove(design.id)
        }
        continue
      }
      // One design the service cannot answer for must not hide the rest of the catalogue.
      const now = await refreshed(reader.workspace, design).catch(() => design)
      if (now.state !== design.state) await store.put(now)
      designs.push(now)
    }
    return json({ designs })
  } catch (error) {
    return problem(error)
  }
}

export async function POST(request: Request) {
  const customer = customerPrincipal(request)
  if (!customer) return json({ error: 'Please sign in again.' }, 401)
  const body = newDesign.safeParse(await request.json().catch(() => null))
  if (!body.success) return json({ error: 'Use a JPG, PNG or WebP picture under 40 MB.' }, 400)
  try {
    const store = await designStoreFor(customer)
    if ((await store.list()).length >= MAX_DESIGNS)
      return json(
        {
          error: `Your catalogue is full (${MAX_DESIGNS} designs). Delete one you no longer need.`,
        },
        409,
      )
    const id = `design-${randomUUID()}`
    const now = new Date().toISOString()
    let confirmedAt = now
    let uploadUrl: string | undefined
    if ('from' in body.data) {
      const earlier = await store.get(body.data.from)
      if (!earlier) throw new DesignServiceError(404, 'That design is no longer in your catalogue.')
      confirmedAt = earlier.confirmedAt
      await designService.copyPicture(customer, id, earlier.id)
    } else {
      uploadUrl = await designService.uploadUrl(customer, id, body.data.type, body.data.bytes)
    }
    await store.put({
      id,
      name: body.data.name,
      state: 'uploading',
      spec: null,
      result: null,
      confirmedAt,
      createdAt: now,
    })
    return json({ id, uploadUrl })
  } catch (error) {
    return problem(error)
  }
}
