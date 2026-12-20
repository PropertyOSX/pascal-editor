// The browser side of "Photo Curtain": hand the room to the render service, wait, get the picture.
// The service itself (Blender Cycles) is described in PHOTO_RENDER.md; nothing here talks to it directly.

export type PhotoPose = {
  position: [number, number, number]
  quaternion: [number, number, number, number]
  /** Vertical field of view in degrees. */
  fov: number
}

export type PhotoStatus = {
  state: 'queued' | 'rendering' | 'done' | 'failed'
  error?: string
}

export class PhotoNotConnected extends Error {
  constructor() {
    super('Photo Curtain is not connected yet.')
  }
}

export class PhotoCancelled extends Error {
  constructor() {
    super('Photo render cancelled.')
  }
}

export const PHOTO_MAX_WIDTH = 1920
export const PHOTO_MAX_HEIGHT = 1080

/** The picture size to ask for: the view's shape, no bigger than the cap. */
export function photoSize(frameWidth: number, frameHeight: number) {
  const scale = Math.min(PHOTO_MAX_WIDTH / frameWidth, PHOTO_MAX_HEIGHT / frameHeight, 1.5)
  return {
    width: Math.max(2, Math.round((frameWidth * scale) / 2) * 2),
    height: Math.max(2, Math.round((frameHeight * scale) / 2) * 2),
  }
}

type Deps = {
  fetch: typeof fetch
  sleep: (ms: number) => Promise<void>
  now: () => number
}

export type PhotoJobInput = {
  glb: ArrayBuffer
  pose: PhotoPose
  width: number
  height: number
  sceneId: string
}

const JOB_ID = /^[A-Za-z0-9_-]{8,64}$/

/** Send the room, poll until the render is done, and return the picture. */
export async function runPhotoJob(
  input: PhotoJobInput,
  deps: Deps,
  signal: AbortSignal,
  options: { pollMs?: number; timeoutMs?: number } = {},
): Promise<Blob> {
  const { pollMs = 3000, timeoutMs = 10 * 60_000 } = options
  const stopIfCancelled = () => {
    if (signal.aborted) throw new PhotoCancelled()
  }

  const started = await deps.fetch('/api/photo-render', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      sceneId: input.sceneId,
      pose: input.pose,
      width: input.width,
      height: input.height,
      bytes: input.glb.byteLength,
    }),
    signal,
  })
  if (started.status === 503) throw new PhotoNotConnected()
  if (!started.ok) throw new Error(await errorText(started, 'Could not start the photo render.'))
  const job = (await started.json()) as { jobId?: string; uploadUrl?: string }
  if (!(job.jobId && JOB_ID.test(job.jobId) && job.uploadUrl?.startsWith('https://'))) {
    throw new Error('The photo service sent an unexpected reply.')
  }

  stopIfCancelled()
  const uploaded = await deps.fetch(job.uploadUrl, {
    method: 'PUT',
    headers: { 'content-type': 'model/gltf-binary' },
    body: input.glb,
    signal,
  })
  if (!uploaded.ok) throw new Error('Could not send the room to the photo service.')

  const begin = deps.now()
  const statusUrl = `/api/photo-render?job=${encodeURIComponent(job.jobId)}`
  while (deps.now() - begin < timeoutMs) {
    stopIfCancelled()
    await deps.sleep(pollMs)
    stopIfCancelled()
    const reply = await deps.fetch(statusUrl, { cache: 'no-store', signal })
    if (!reply.ok) throw new Error(await errorText(reply, 'Could not check the photo render.'))
    const status = (await reply.json()) as PhotoStatus
    if (status.state === 'failed') throw new Error(status.error || 'The photo render failed.')
    if (status.state === 'done') {
      const image = await deps.fetch(`${statusUrl}&image=1`, { cache: 'no-store', signal })
      if (!image.ok) throw new Error('The picture could not be downloaded.')
      return image.blob()
    }
  }
  throw new Error('The photo render took too long.')
}

async function errorText(response: Response, fallback: string) {
  try {
    const body = (await response.json()) as { error?: string }
    return body.error || fallback
  } catch {
    return fallback
  }
}
