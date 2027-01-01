import type { Artwork, ArtworkResult, ArtworkSpec } from './maker-layout'

// The studio's side of the render service's /designs endpoints: private storage for customers' pictures and
// the machine that makes the finished files. Server only; the key never reaches the browser.

const WAIT_MS = 15_000

function target(env = process.env) {
  const url = env.PHOTO_RENDER_URL
  const key = env.PHOTO_RENDER_KEY
  if (!url || !key) return null
  // The service itself is always https; plain http is only for a copy running on this machine in development.
  const local = env.NODE_ENV === 'development' && url.startsWith('http://127.0.0.1:')
  return url.startsWith('https://') || local ? { base: url.replace(/\/+$/, ''), key } : null
}

export class ArtworkServiceError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

const MESSAGES: Record<string, string> = {
  daily_limit_for_this_customer: 'You have made 10 artworks today. Try again tomorrow.',
  daily_limit_reached: 'The maker is very busy today. Please try again tomorrow.',
  monthly_limit_reached: 'The maker is paused for now. Please try again later.',
  no_picture: 'Your picture did not arrive. Please try again.',
  too_large: 'That picture file is too large. Use one under 40 MB.',
}

const call = (customer: string, path: string, method: string, body?: unknown) =>
  serviceCall(`/designs/${customer}/${path}`, method, body)

/** Where a finished file is: a short-lived link into the service's own storage, or null. */
export function storageLink(value: string | null) {
  const link = value ? new URL(value) : null
  const local = process.env.NODE_ENV === 'development' && link?.hostname === '127.0.0.1'
  return link && (local || (link.protocol === 'https:' && link.hostname.endsWith('.amazonaws.com')))
    ? link
    : null
}

export async function serviceCall(path: string, method: string, body?: unknown) {
  const to = target()
  if (!to) throw new ArtworkServiceError(503, 'The maker is not connected yet.')
  let reply: Response
  try {
    reply = await fetch(to.base + path, {
      method,
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(WAIT_MS),
      headers: {
        authorization: `Bearer ${to.key}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  } catch {
    throw new ArtworkServiceError(502, 'The maker could not be reached. Please try again.')
  }
  if (reply.status === 302 || reply.ok) return reply
  const refused = (await reply.json().catch(() => null)) as { error?: string } | null
  const message = MESSAGES[refused?.error ?? '']
  if (message) throw new ArtworkServiceError(reply.status, message)
  throw new ArtworkServiceError(
    reply.status === 404 ? 404 : 502,
    reply.status === 404 ? 'Not found.' : 'The maker refused that. Please try again.',
  )
}

export const artworkService = {
  async uploadUrl(customer: string, id: string, type: string, bytes: number) {
    const reply = await call(customer, id, 'POST', { type, bytes })
    return ((await reply.json()) as { uploadUrl: string }).uploadUrl
  },
  async copyPicture(customer: string, id: string, from: string) {
    await call(customer, id, 'POST', { from })
  },
  async make(customer: string, id: string, spec: ArtworkSpec) {
    await call(customer, `${id}/make`, 'POST', spec)
  },
  async status(customer: string, id: string) {
    return (await (await call(customer, id, 'GET')).json()) as {
      state: 'queued' | 'making' | 'ready' | 'failed'
      progress?: number
      error?: string
      result?: ArtworkResult
    }
  },
  /** A link to one finished file that stops working after a few minutes. */
  async fileUrl(customer: string, id: string, name: string) {
    return (await call(customer, `${id}/file/${name}`, 'GET')).headers.get('location')
  },
  async remove(customer: string, id: string) {
    await call(customer, id, 'DELETE')
  },
}

/** An artwork's record brought up to date with the service. */
export async function refreshed(customer: string, artwork: Artwork): Promise<Artwork> {
  if (artwork.state !== 'making') return artwork
  const now = await artworkService.status(customer, artwork.id)
  const { progress: _progress, error: _error, ...rest } = artwork
  if (now.state === 'ready' && now.result) return { ...rest, state: 'ready', result: now.result }
  if (now.state === 'failed') return { ...rest, state: 'failed', error: now.error }
  return { ...rest, ...(now.progress === undefined ? {} : { progress: now.progress }) }
}
