'use client'

import { emitter, type SnapshotCapturedEvent, type SnapshotCaptureFailedEvent } from '@pascal-app/core'
import { useCallback, useEffect, useRef, useState } from 'react'
import { PHOTO_PASSES, photoRenderSupported, startPhotoRender } from '@/lib/photo-render'

const CAPTURE_TIMEOUT_MS = 60_000
const SUPERSAMPLE = 3
const PHOTO_SAMPLES_SHOWN = 2

type PhotoState = {
  state: 'starting' | 'rendering' | 'failed'
  samples: number
  stage?: string
  message?: string
}

type Frame = { left: number; top: number; width: number; height: number }

/** The visible 3D canvas: the largest on the page, since the editor draws small ones too. */
function viewCanvasFrame(): Frame | null {
  let best: Frame | null = null
  for (const canvas of document.querySelectorAll('canvas')) {
    const rect = canvas.getBoundingClientRect()
    if (rect.width < 200 || rect.height < 200) continue
    if (!best || rect.width * rect.height > best.width * best.height) {
      best = { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
    }
  }
  return best
}

function captureView(projectId: string): Promise<Blob> {
  const requestId = `curtain-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
  return new Promise<Blob>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer)
      emitter.off('snapshot:captured', onCaptured)
      emitter.off('snapshot:capture-failed', onFailed)
    }
    const onCaptured = (event: SnapshotCapturedEvent) => {
      if (event.requestId !== requestId) return
      stop()
      resolve(event.blob)
    }
    const onFailed = (event: SnapshotCaptureFailedEvent) => {
      if (event.requestId !== requestId) return
      stop()
      reject(new Error(event.error))
    }
    const timer = setTimeout(() => {
      stop()
      reject(new Error('No picture came back from the 3D view'))
    }, CAPTURE_TIMEOUT_MS)
    emitter.on('snapshot:captured', onCaptured)
    emitter.on('snapshot:capture-failed', onFailed)
    emitter.emit('camera-controls:generate-thumbnail', {
      projectId,
      requestId,
      ephemeral: true,
      captureMode: 'viewport',
      edges: 'off',
      supersample: SUPERSAMPLE,
    })
  })
}

/**
 * A curtain over the room: the live view on the left of the handle, a high-resolution
 * picture of the same view on the right. Drag the handle across to compare.
 */
export function Curtain({ projectId, roomName }: { projectId: string; roomName: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [shot, setShot] = useState<{ url: string; frame: Frame } | null>(null)
  const [split, setSplit] = useState(50)
  const [mode, setMode] = useState<'photo' | 'quick'>('photo')
  const [photo, setPhoto] = useState<PhotoState>({ state: 'starting', samples: 0 })
  const photoCanvas = useRef<HTMLCanvasElement>(null)
  const dragging = useRef(false)
  const urlRef = useRef<string | null>(null)

  const release = useCallback(() => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    urlRef.current = null
  }, [])
  useEffect(() => release, [release])

  const take = useCallback(async () => {
    if (busy) return
    const frame = viewCanvasFrame()
    if (!frame) {
      setError('The 3D view is not ready yet.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const blob = await captureView(projectId)
      release()
      urlRef.current = URL.createObjectURL(blob)
      setShot({ url: urlRef.current, frame })
      setSplit(50)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not capture the view.')
    } finally {
      setBusy(false)
    }
  }, [busy, projectId, release])

  useEffect(() => {
    const canvas = photoCanvas.current
    if (!shot || mode !== 'photo' || !canvas) return
    if (!photoRenderSupported()) {
      setPhoto({
        state: 'failed',
        samples: 0,
        message: 'This device cannot draw the photo view, so you are seeing the high-resolution picture.',
      })
      return
    }
    let cancelled = false
    let render: { dispose(): void } | null = null
    const fail = (error: Error) => {
      if (!cancelled) setPhoto({ state: 'failed', samples: 0, message: error.message })
    }
    setPhoto({ state: 'starting', samples: 0 })
    startPhotoRender({
      canvas,
      width: shot.frame.width,
      height: shot.frame.height,
      onProgress: ({ samples, stage }) => {
        if (cancelled) return
        setPhoto((previous) =>
          previous.state === 'failed'
            ? previous
            : { state: 'rendering', stage, samples: samples === null ? previous.samples : Math.round(samples) },
        )
      },
      onError: fail,
    })
      .then((started) => {
        if (cancelled) started.dispose()
        else render = started
      })
      .catch((caught) => fail(caught instanceof Error ? caught : new Error('The photo view failed.')))
    return () => {
      cancelled = true
      render?.dispose()
    }
  }, [shot, mode])

  const close = useCallback(() => {
    release()
    setShot(null)
  }, [release])

  const move = useCallback(
    (clientX: number) => {
      if (!shot) return
      const next = ((clientX - shot.frame.left) / shot.frame.width) * 100
      setSplit(Math.min(100, Math.max(0, next)))
    },
    [shot],
  )

  const photoShowing =
    mode === 'photo' && photo.state === 'rendering' && photo.samples >= PHOTO_SAMPLES_SHOWN

  const fileName = `${roomName.replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'room'} high resolution.png`

  return (
    <>
      <div className="pointer-events-auto flex items-center gap-2">
        <button
          className="rounded border px-3 py-1 text-xs"
          disabled={busy}
          onClick={() => void take()}
          type="button"
        >
          {busy ? 'Rendering…' : shot ? 'Retake curtain' : 'Curtain'}
        </button>
        {error && <span className="text-destructive text-xs">{error}</span>}
      </div>
      {shot && (
        <div
          style={{
            position: 'fixed',
            left: shot.frame.left,
            top: shot.frame.top,
            width: shot.frame.width,
            height: shot.frame.height,
            zIndex: 40,
            pointerEvents: 'none',
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            alt={`${roomName}, high resolution`}
            draggable={false}
            src={shot.url}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'fill',
              clipPath: `inset(0 0 0 ${split}%)`,
            }}
          />
          {mode === 'photo' && (
            <canvas
              key={shot.url}
              ref={photoCanvas}
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                clipPath: `inset(0 0 0 ${split}%)`,
                visibility:
                  photo.state === 'rendering' && photo.samples >= PHOTO_SAMPLES_SHOWN
                    ? 'visible'
                    : 'hidden',
              }}
            />
          )}
          <div
            aria-label="Drag to compare the live view with the high resolution picture"
            aria-valuemax={100}
            aria-valuemin={0}
            aria-valuenow={Math.round(split)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft') setSplit((value) => Math.max(0, value - 2))
              if (event.key === 'ArrowRight') setSplit((value) => Math.min(100, value + 2))
            }}
            onPointerCancel={() => {
              dragging.current = false
            }}
            onPointerDown={(event) => {
              dragging.current = true
              event.currentTarget.setPointerCapture(event.pointerId)
              move(event.clientX)
            }}
            onPointerMove={(event) => {
              if (dragging.current) move(event.clientX)
            }}
            onPointerUp={() => {
              dragging.current = false
            }}
            role="slider"
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: `${split}%`,
              width: 44,
              marginLeft: -22,
              cursor: 'ew-resize',
              pointerEvents: 'auto',
              touchAction: 'none',
              display: 'flex',
              justifyContent: 'center',
            }}
            tabIndex={0}
          >
            <div style={{ width: 3, height: '100%', background: '#fff', boxShadow: '0 0 6px #0008' }} />
            <div
              style={{
                position: 'absolute',
                top: '50%',
                width: 36,
                height: 36,
                marginTop: -18,
                borderRadius: 18,
                background: '#fff',
                boxShadow: '0 1px 8px #0006',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 14,
              }}
            >
              ⇄
            </div>
          </div>
          <div
            style={{
              position: 'absolute',
              right: 12,
              top: 12,
              display: 'flex',
              gap: 8,
              pointerEvents: 'auto',
            }}
          >
            <button
              className="rounded border bg-background px-3 py-1 text-xs"
              onClick={() => setMode((value) => (value === 'photo' ? 'quick' : 'photo'))}
              type="button"
            >
              {mode === 'photo' ? 'Photo view: on' : 'Photo view: off'}
            </button>
            <a className="rounded border bg-background px-3 py-1 text-xs" download={fileName} href={shot.url}>
              Download
            </a>
            <button className="rounded border bg-background px-3 py-1 text-xs" onClick={close} type="button">
              Close
            </button>
          </div>
          <div
            style={{
              position: 'absolute',
              left: 12,
              bottom: 12,
              fontSize: 11,
              color: '#fff',
              textShadow: '0 1px 3px #000',
            }}
          >
            Live view ← → {photoShowing ? 'Photo render' : 'High resolution'}
          </div>
          {mode === 'photo' && (
            <div
              style={{
                position: 'absolute',
                left: 12,
                bottom: 30,
                maxWidth: '60%',
                fontSize: 11,
                color: '#fff',
                textShadow: '0 1px 3px #000',
              }}
            >
              {photo.state === 'starting' && 'Starting the photo view…'}
              {photo.state === 'rendering' &&
                (photo.stage === 'denoising'
                  ? 'Cleaning up the picture…'
                  : photo.samples >= PHOTO_PASSES
                    ? 'Photo render: done'
                    : `Photo render: pass ${photo.samples} of ${PHOTO_PASSES}`)}
              {photo.state === 'failed' && photo.message}
            </div>
          )}
        </div>
      )}
    </>
  )
}
