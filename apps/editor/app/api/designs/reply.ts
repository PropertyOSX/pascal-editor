import { ArtworkServiceError } from '@/lib/artwork-service'

export const ARTWORK_ID = /^design-[a-f0-9-]{36}$/

export const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })

export function problem(error: unknown) {
  if (error instanceof ArtworkServiceError) return json({ error: error.message }, error.status)
  console.error('[artworks]', error)
  return json({ error: 'Your catalogue could not be opened. Please try again.' }, 503)
}
