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
  /** 0 to 1, when the service reports it. */
  progress?: number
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

export const PHOTO_TIMES = [
  { id: 'morning', label: 'Morning' },
  { id: 'midday', label: 'Midday' },
  { id: 'evening', label: 'Evening' },
  { id: 'overcast', label: 'Overcast' },
  { id: 'night', label: 'Night' },
] as const
export const PHOTO_LAMPS = [
  { id: 'off', label: 'Off' },
  { id: 'led', label: 'White LED' },
  { id: 'warm', label: 'Warm white' },
  { id: 'incandescent', label: 'Incandescent' },
  { id: 'spots', label: 'Spotlights' },
] as const
export const PHOTO_VIEWS = [
  { id: 'catalogue', label: 'Catalogue view' },
  { id: 'studio', label: 'My view' },
] as const

export type PhotoLook = {
  time: (typeof PHOTO_TIMES)[number]['id']
  lamps: (typeof PHOTO_LAMPS)[number]['id']
  camera: (typeof PHOTO_VIEWS)[number]['id']
}

export const DEFAULT_PHOTO_LOOK: PhotoLook = { time: 'midday', lamps: 'led', camera: 'catalogue' }

/** The look from a request body, or null when any choice is not on the menu. */
export function validPhotoLook(value: unknown): PhotoLook | null {
  if (!value || typeof value !== 'object') return null
  const look = value as Record<string, unknown>
  const time = PHOTO_TIMES.find((o) => o.id === look.time)
  const lamps = PHOTO_LAMPS.find((o) => o.id === look.lamps)
  const camera = PHOTO_VIEWS.find((o) => o.id === look.camera)
  return time && lamps && camera ? { time: time.id, lamps: lamps.id, camera: camera.id } : null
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
  look: PhotoLook
  /** A picture, or the whole room as a 3D page. */
  kind?: 'photo' | 'walkthrough'
}

const JOB_ID = /^[A-Za-z0-9_-]{8,64}$/

/** Send the room and return the id of the job making its picture or 3D page. */
export async function startRenderJob(
  input: PhotoJobInput,
  deps: Pick<Deps, 'fetch'>,
  signal: AbortSignal,
): Promise<string> {
  const started = await deps.fetch('/api/photo-render', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      sceneId: input.sceneId,
      pose: input.pose,
      width: input.width,
      height: input.height,
      bytes: input.glb.byteLength,
      look: input.look,
      kind: input.kind ?? 'photo',
    }),
    signal,
  })
  if (started.status === 503) throw new PhotoNotConnected()
  if (!started.ok) throw new Error(await errorText(started, 'Could not start the photo render.'))
  const job = (await started.json()) as { jobId?: string; uploadUrl?: string }
  if (!(job.jobId && JOB_ID.test(job.jobId) && job.uploadUrl?.startsWith('https://'))) {
    throw new Error('The photo service sent an unexpected reply.')
  }

  if (signal.aborted) throw new PhotoCancelled()
  const uploaded = await deps.fetch(job.uploadUrl, {
    method: 'PUT',
    headers: { 'content-type': 'model/gltf-binary' },
    body: input.glb,
    signal,
  })
  if (!uploaded.ok) throw new Error('Could not send the room to the photo service.')
  return job.jobId
}

/** Where a job has got to. */
export async function renderJobStatus(
  jobId: string,
  deps: Pick<Deps, 'fetch'>,
  signal: AbortSignal,
): Promise<PhotoStatus> {
  const reply = await deps.fetch(`/api/photo-render?job=${encodeURIComponent(jobId)}`, {
    cache: 'no-store',
    signal,
  })
  if (!reply.ok) throw new Error(await errorText(reply, 'Could not check the render.'))
  return (await reply.json()) as PhotoStatus
}

/** The finished 3D page: a redirect to a short-lived link in the service's own storage. */
export const walkthroughUrl = (jobId: string) =>
  `/api/photo-render?job=${encodeURIComponent(jobId)}&walkthrough=1`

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

  const jobId = await startRenderJob(input, deps, signal)
  const begin = deps.now()
  while (deps.now() - begin < timeoutMs) {
    stopIfCancelled()
    await deps.sleep(pollMs)
    stopIfCancelled()
    const status = await renderJobStatus(jobId, deps, signal)
    if (status.state === 'failed') throw new Error(status.error || 'The photo render failed.')
    if (status.state === 'done') {
      const image = await deps.fetch(`/api/photo-render?job=${encodeURIComponent(jobId)}&image=1`, {
        cache: 'no-store',
        signal,
      })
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
