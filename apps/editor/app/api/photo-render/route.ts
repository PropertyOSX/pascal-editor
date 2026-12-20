import { NextResponse } from 'next/server'
import { PHOTO_MAX_HEIGHT, PHOTO_MAX_WIDTH } from '@/lib/photo-render'

export const dynamic = 'force-dynamic'

const JOB_ID = /^[A-Za-z0-9_-]{8,64}$/
const SCENE_ID = /^[a-z0-9-]{1,64}$/
const MAX_GLB_BYTES = 200 * 1024 * 1024
const WAIT_MS = 15_000

// Photo Curtain: this studio only hands the request to the render service (PHOTO_RENDER.md) and
// passes the answer back. Without PHOTO_RENDER_URL and PHOTO_RENDER_KEY it says "not connected".
function service() {
  const url = process.env.PHOTO_RENDER_URL
  const key = process.env.PHOTO_RENDER_KEY
  if (!(url?.startsWith('https://') && key)) return null
  return { base: url.replace(/\/+$/, ''), key }
}

const call = (base: string, key: string, path: string, init?: RequestInit) =>
  fetch(base + path, {
    ...init,
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(WAIT_MS),
    headers: { ...init?.headers, authorization: `Bearer ${key}` },
  })

const finite = (value: unknown, count: number) =>
  Array.isArray(value) && value.length === count && value.every((n) => Number.isFinite(n))

const notConnected = () =>
  NextResponse.json({ error: 'Photo Curtain is not connected yet.' }, { status: 503 })

export async function POST(request: Request) {
  const target = service()
  if (!target) return notConnected()
  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'Bad request.' }, { status: 400 })
  }
  const pose = body.pose as { position?: unknown; quaternion?: unknown; fov?: unknown } | undefined
  const { width, height, bytes, sceneId } = body
  const valid =
    typeof sceneId === 'string' &&
    SCENE_ID.test(sceneId) &&
    pose &&
    finite(pose.position, 3) &&
    finite(pose.quaternion, 4) &&
    typeof pose.fov === 'number' &&
    pose.fov > 5 &&
    pose.fov < 120 &&
    Number.isInteger(width) &&
    Number.isInteger(height) &&
    (width as number) >= 64 &&
    (height as number) >= 64 &&
    (width as number) <= PHOTO_MAX_WIDTH &&
    (height as number) <= PHOTO_MAX_HEIGHT &&
    typeof bytes === 'number' &&
    bytes > 0 &&
    bytes <= MAX_GLB_BYTES
  if (!valid) return NextResponse.json({ error: 'Bad request.' }, { status: 400 })
  try {
    const reply = await call(target.base, target.key, '/jobs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sceneId, pose, width, height, bytes }),
    })
    if (!reply.ok) {
      return NextResponse.json({ error: 'The photo service refused the job.' }, { status: 502 })
    }
    const job = (await reply.json()) as { jobId?: string; uploadUrl?: string }
    if (!(job.jobId && JOB_ID.test(job.jobId) && job.uploadUrl?.startsWith('https://'))) {
      return NextResponse.json(
        { error: 'The photo service sent an unexpected reply.' },
        { status: 502 },
      )
    }
    return NextResponse.json({ jobId: job.jobId, uploadUrl: job.uploadUrl })
  } catch {
    return NextResponse.json({ error: 'The photo service could not be reached.' }, { status: 502 })
  }
}

export async function GET(request: Request) {
  const target = service()
  if (!target) return notConnected()
  const params = new URL(request.url).searchParams
  const job = params.get('job') ?? ''
  if (!JOB_ID.test(job)) return NextResponse.json({ error: 'Bad request.' }, { status: 400 })
  try {
    if (params.get('image') === '1') {
      const reply = await call(target.base, target.key, `/jobs/${job}/image`)
      if (!(reply.ok && reply.body)) {
        return NextResponse.json({ error: 'No picture yet.' }, { status: 404 })
      }
      return new Response(reply.body, {
        headers: { 'content-type': 'image/png', 'cache-control': 'no-store' },
      })
    }
    const reply = await call(target.base, target.key, `/jobs/${job}`)
    if (!reply.ok)
      return NextResponse.json({ error: 'Could not check the render.' }, { status: 502 })
    const status = (await reply.json()) as { state?: string; error?: string }
    const known = ['queued', 'rendering', 'done', 'failed'].includes(status.state ?? '')
    const state = known ? status.state : 'failed'
    return NextResponse.json({
      state,
      ...(state === 'failed' ? { error: status.error ?? 'The photo render failed.' } : {}),
    })
  } catch {
    return NextResponse.json({ error: 'The photo service could not be reached.' }, { status: 502 })
  }
}
