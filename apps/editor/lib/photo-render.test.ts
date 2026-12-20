import { describe, expect, it } from 'bun:test'
import {
  PhotoCancelled,
  type PhotoJobInput,
  PhotoNotConnected,
  photoSize,
  runPhotoJob,
  validPhotoLook,
} from './photo-render'

const input: PhotoJobInput = {
  glb: new ArrayBuffer(8),
  pose: { position: [1, 2, 3], quaternion: [0, 0, 0, 1], fov: 50 },
  width: 1280,
  height: 720,
  sceneId: 'room-1',
  look: { time: 'evening', lamps: 'warm', camera: 'catalogue' },
}

function fakeServer(states: string[], options: { start?: number; upload?: number } = {}) {
  const calls: string[] = []
  let polls = 0
  const fetcher = (async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${url}`)
    if (url === '/api/photo-render' && init?.method === 'POST') {
      if (options.start && options.start !== 200)
        return new Response('{}', { status: options.start })
      return Response.json({
        jobId: 'job_12345678',
        uploadUrl: 'https://render.example/upload/abc',
      })
    }
    if (url.startsWith('https://render.example/upload')) {
      return new Response('', { status: options.upload ?? 200 })
    }
    if (url.endsWith('&image=1')) return new Response(new Blob(['png']), { status: 200 })
    const state = states[Math.min(polls++, states.length - 1)]
    return Response.json(state === 'failed' ? { state, error: 'Blender crashed' } : { state })
  }) as unknown as typeof fetch
  let clock = 0
  const deps = {
    fetch: fetcher,
    sleep: async (ms: number) => {
      clock += ms
    },
    now: () => clock,
  }
  return { deps, calls }
}

describe('photo size', () => {
  it('keeps the view shape and stays inside the cap', () => {
    expect(photoSize(1280, 720)).toEqual({ width: 1920, height: 1080 })
    expect(photoSize(3840, 2160)).toEqual({ width: 1920, height: 1080 })
    expect(photoSize(800, 1000)).toEqual({ width: 864, height: 1080 })
  })
})

describe('photo job', () => {
  it('sends the room, waits through queued and rendering, and returns the picture', async () => {
    const { deps, calls } = fakeServer(['queued', 'rendering', 'done'])
    const blob = await runPhotoJob(input, deps, new AbortController().signal)
    expect(await blob.text()).toBe('png')
    expect(calls[0]).toBe('POST /api/photo-render')
    expect(calls[1]).toBe('PUT https://render.example/upload/abc')
    expect(
      calls.filter((call) => call.startsWith('GET /api/photo-render?job=job_12345678')).length,
    ).toBe(4)
  })

  it('says not connected when the studio has no render service', async () => {
    const { deps } = fakeServer(['done'], { start: 503 })
    await expect(runPhotoJob(input, deps, new AbortController().signal)).rejects.toBeInstanceOf(
      PhotoNotConnected,
    )
  })

  it('reports a failed render and a failed upload', async () => {
    await expect(
      runPhotoJob(input, fakeServer(['rendering', 'failed']).deps, new AbortController().signal),
    ).rejects.toThrow('Blender crashed')
    await expect(
      runPhotoJob(input, fakeServer(['done'], { upload: 500 }).deps, new AbortController().signal),
    ).rejects.toThrow('Could not send the room')
  })

  it('stops when cancelled and when it takes too long', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(
      runPhotoJob(input, fakeServer(['done']).deps, controller.signal),
    ).rejects.toBeInstanceOf(PhotoCancelled)
    await expect(
      runPhotoJob(input, fakeServer(['rendering']).deps, new AbortController().signal, {
        pollMs: 1000,
        timeoutMs: 5000,
      }),
    ).rejects.toThrow('took too long')
  })
})

describe('validPhotoLook', () => {
  it('accepts a look from the menu and nothing else', () => {
    const look = { time: 'night', lamps: 'spots', camera: 'studio' }
    expect(validPhotoLook(look)).toEqual(look)
    expect(validPhotoLook({ ...look, time: 'dawn' })).toBeNull()
    expect(validPhotoLook({ ...look, camera: 'drone' })).toBeNull()
    expect(validPhotoLook(null)).toBeNull()
    expect(validPhotoLook('midday')).toBeNull()
    expect(validPhotoLook({ time: 'night' })).toBeNull()
  })

  it('sends the chosen look with the job', async () => {
    const { deps, calls } = fakeServer(['done'])
    const sent: string[] = []
    const inner = deps.fetch
    deps.fetch = (async (url: string, init?: RequestInit) => {
      if (url === '/api/photo-render' && init?.method === 'POST') sent.push(String(init.body))
      return inner(url, init)
    }) as unknown as typeof fetch
    await runPhotoJob(input, deps, new AbortController().signal, { pollMs: 1 })
    expect(JSON.parse(sent[0] ?? '{}').look).toEqual(input.look)
    expect(calls.length).toBeGreaterThan(0)
  })
})
