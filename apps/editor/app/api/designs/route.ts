import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { artworkReaders } from '@/lib/artwork-access'
import { ArtworkServiceError, artworkService, refreshed } from '@/lib/artwork-service'
import { artworkStoreFor } from '@/lib/artwork-store'
import { customerPrincipal } from '@/lib/decoratus-customer-auth'
import type { Artwork } from '@/lib/maker-layout'
import { json, problem } from './reply'

export const dynamic = 'force-dynamic'

const MAX_ARTWORKS = 40
const ABANDONED_MS = 24 * 60 * 60_000
const name = z.string().trim().min(1).max(80)
const newArtwork = z.union([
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
  const reader = artworkReaders(request)[0]
  if (!reader) return json({ error: 'Please sign in again.' }, 401)
  try {
    const store = await artworkStoreFor(reader.workspace)
    if (reader.staff) await store.logAccess('list', null)
    const artworks: Artwork[] = []
    for (const artwork of await store.list()) {
      if (artwork.state === 'uploading') {
        // Never finished: tidy it away once it is certain nobody is still sending the picture.
        if (Date.now() - Date.parse(artwork.createdAt) > ABANDONED_MS) {
          await artworkService.remove(reader.workspace, artwork.id)
          await store.remove(artwork.id)
        }
        continue
      }
      // One artwork the service cannot answer for must not hide the rest of the catalogue.
      const now = await refreshed(reader.workspace, artwork).catch(() => artwork)
      if (now.state !== artwork.state) await store.put(now)
      artworks.push(now)
    }
    return json({ artworks })
  } catch (error) {
    return problem(error)
  }
}

export async function POST(request: Request) {
  const customer = customerPrincipal(request)
  if (!customer) return json({ error: 'Please sign in again.' }, 401)
  const body = newArtwork.safeParse(await request.json().catch(() => null))
  if (!body.success) return json({ error: 'Use a JPG, PNG or WebP picture under 40 MB.' }, 400)
  try {
    const store = await artworkStoreFor(customer)
    if ((await store.list()).length >= MAX_ARTWORKS)
      return json(
        {
          error: `Your catalogue is full (${MAX_ARTWORKS} artworks). Delete one you no longer need.`,
        },
        409,
      )
    const id = `design-${randomUUID()}`
    const now = new Date().toISOString()
    let confirmedAt = now
    let uploadUrl: string | undefined
    if ('from' in body.data) {
      const earlier = await store.get(body.data.from)
      if (!earlier)
        throw new ArtworkServiceError(404, 'That artwork is no longer in your catalogue.')
      confirmedAt = earlier.confirmedAt
      await artworkService.copyPicture(customer, id, earlier.id)
    } else {
      uploadUrl = await artworkService.uploadUrl(customer, id, body.data.type, body.data.bytes)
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
