'use client'

import {
  emitter,
  type SnapshotCapturedEvent,
  type SnapshotCaptureFailedEvent,
  useScene,
} from '@pascal-app/core'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { curtainState, useCurtainOpen } from '@/lib/curtain-state'
import { photoExporter } from '@/lib/photo-export'
import {
  DEFAULT_PHOTO_LOOK,
  PHOTO_LAMPS,
  PHOTO_TIMES,
  PHOTO_VIEWS,
  PhotoCancelled,
  type PhotoLook,
  PhotoNotConnected,
  photoSize,
  runPhotoJob,
} from '@/lib/photo-render'

const CAPTURE_TIMEOUT_MS = 60_000
const SUPERSAMPLE = 3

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
export function Curtain({
  projectId,
  roomName,
  sceneId,
}: {
  projectId: string
  roomName: string
  sceneId: string
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [shot, setShot] = useState<{ url: string; frame: Frame; kind: 'sharp' | 'photo' } | null>(
    null,
  )
  const [working, setWorking] = useState(false)
  const [menu, setMenu] = useState(false)
  const [look, setLook] = useState<PhotoLook>(DEFAULT_PHOTO_LOOK)
  const job = useRef<AbortController | null>(null)
  const [split, setSplit] = useState(50)
  const dragging = useRef(false)
  const urlRef = useRef<string | null>(null)
  const [mounted, setMounted] = useState(false)
  const [bar, setBar] = useState<{ top: number } | null>(null)
  const [notice, setNotice] = useState(0)
  const open = shot !== null || working

  useEffect(() => setMounted(true), [])

  // Sit on the same row as the wall buttons, at the right-hand edge of the page.
  useEffect(() => {
    const place = () => {
      const row = document.querySelector('[data-customer-toolbar]')?.getBoundingClientRect()
      setBar({ top: row ? Math.max(4, row.top + (row.height - 28) / 2) : 12 })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [])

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
      setShot({ url: urlRef.current, frame, kind: 'sharp' })
      setSplit(50)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not capture the view.')
    } finally {
      setBusy(false)
    }
  }, [busy, projectId, release])

  const takePhoto = useCallback(async () => {
    if (busy || working) return
    const frame = viewCanvasFrame()
    const exporter = photoExporter.get()
    if (!(frame && exporter)) {
      setError('The 3D view is not ready yet.')
      return
    }
    setError(null)
    setMenu(false)
    setWorking(true)
    const controller = new AbortController()
    job.current = controller
    try {
      // The room and the camera are read together, now, so the picture matches this view.
      const pose = exporter.pose()
      const glb = await exporter.exportRoom()
      const size = photoSize(frame.width, frame.height)
      const blob = await runPhotoJob(
        { glb, pose, ...size, sceneId, look },
        {
          fetch: (input, init) => fetch(input, init),
          sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
          now: Date.now,
        },
        controller.signal,
      )
      if (controller.signal.aborted) return
      release()
      urlRef.current = URL.createObjectURL(blob)
      setShot({ url: urlRef.current, frame, kind: 'photo' })
      setSplit(50)
    } catch (caught) {
      if (caught instanceof PhotoCancelled || controller.signal.aborted) return
      setError(
        caught instanceof PhotoNotConnected
          ? caught.message
          : caught instanceof Error
            ? caught.message
            : 'The photo render failed.',
      )
    } finally {
      if (job.current === controller) job.current = null
      setWorking(false)
    }
  }, [busy, working, release, sceneId, look])

  const close = useCallback(() => {
    job.current?.abort()
    job.current = null
    setWorking(false)
    release()
    setShot(null)
  }, [release])

  // The room is a still picture while the curtain is open: no edits, no view moves, no shortcuts.
  useEffect(() => {
    curtainState.set(open)
    if (!open) return
    const scene = useScene.getState()
    const wasReadOnly = scene.readOnly
    scene.setReadOnly(true)
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement | null)?.closest('[data-curtain-ui]')) return
      event.stopImmediatePropagation()
      event.preventDefault()
      if (event.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey, true)
    // Any click outside the curtain's own controls does nothing except say why.
    const onPointer = (event: Event) => {
      if ((event.target as HTMLElement | null)?.closest('[data-curtain-ui]')) return
      event.stopImmediatePropagation()
      event.preventDefault()
      if (event.type === 'pointerdown') setNotice(Date.now())
    }
    const kinds = ['pointerdown', 'mousedown', 'click', 'dblclick', 'contextmenu'] as const
    for (const kind of kinds) window.addEventListener(kind, onPointer, true)
    return () => {
      for (const kind of kinds) window.removeEventListener(kind, onPointer, true)
      window.removeEventListener('keydown', onKey, true)
      useScene.getState().setReadOnly(wasReadOnly)
      curtainState.set(false)
    }
  }, [open, close])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(0), 4000)
    return () => clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (!open) setNotice(0)
  }, [open])

  const move = useCallback(
    (clientX: number) => {
      if (!shot) return
      const next = ((clientX - shot.frame.left) / shot.frame.width) * 100
      setSplit(Math.min(100, Math.max(0, next)))
    },
    [shot],
  )

  const fileName = `${roomName.replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'room'} ${shot?.kind === 'photo' ? 'photo render' : 'high resolution'}.png`

  return (
    <>
      {mounted &&
        bar &&
        createPortal(
          <div
            className="pointer-events-auto flex items-center gap-2"
            data-curtain-ui
            style={{ position: 'fixed', right: 16, top: bar.top, zIndex: 60 }}
          >
            {error && <span className="text-destructive text-xs">{error}</span>}
            {shot && (
              <>
                <a
                  className="rounded border border-[#20211f]/30 bg-[#f5f1e8] px-3 py-1 text-xs font-medium text-[#20211f] hover:bg-white disabled:opacity-60"
                  download={fileName}
                  href={shot.url}
                >
                  Download
                </a>
                <button
                  className="rounded border border-[#20211f]/30 bg-[#f5f1e8] px-3 py-1 text-xs font-medium text-[#20211f] hover:bg-white disabled:opacity-60"
                  onClick={close}
                  type="button"
                >
                  Close
                </button>
              </>
            )}
            <button
              className="rounded border border-[#20211f]/30 bg-[#f5f1e8] px-3 py-1 text-xs font-medium text-[#20211f] hover:bg-white disabled:opacity-60"
              disabled={busy || working}
              onClick={() => void take()}
              type="button"
            >
              {busy ? 'Rendering…' : shot?.kind === 'sharp' ? 'Retake curtain' : 'Curtain'}
            </button>
            <button
              className="rounded border border-[#20211f]/30 bg-[#f5f1e8] px-3 py-1 text-xs font-medium text-[#20211f] hover:bg-white disabled:opacity-60"
              disabled={busy || working}
              onClick={() => setMenu((open) => !open)}
              type="button"
            >
              {working
                ? 'Rendering photo…'
                : shot?.kind === 'photo'
                  ? 'Retake photo'
                  : 'Photo Curtain'}
            </button>
          </div>,
          document.body,
        )}
      {mounted &&
        menu &&
        bar &&
        !working &&
        createPortal(
          <div
            className="pointer-events-auto flex w-80 flex-col gap-3 rounded border border-[#20211f]/30 bg-[#f5f1e8] p-3 text-xs text-[#20211f] shadow-lg"
            data-curtain-ui
            style={{ position: 'fixed', right: 16, top: bar.top + 36, zIndex: 65 }}
          >
            <LookChoice
              label="Time of day"
              onPick={(time) => setLook((l) => ({ ...l, time }))}
              options={PHOTO_TIMES}
              value={look.time}
            />
            <LookChoice
              label="Room lighting"
              onPick={(lamps) => setLook((l) => ({ ...l, lamps }))}
              options={PHOTO_LAMPS}
              value={look.lamps}
            />
            <LookChoice
              label="View"
              onPick={(camera) => setLook((l) => ({ ...l, camera }))}
              options={PHOTO_VIEWS}
              value={look.camera}
            />
            <button
              className="rounded border border-[#20211f] bg-[#20211f] px-3 py-1.5 text-xs font-medium text-[#f5f1e8] hover:bg-black"
              onClick={() => void takePhoto()}
              type="button"
            >
              Create photo
            </button>
          </div>,
          document.body,
        )}
      {mounted &&
        open &&
        notice > 0 &&
        createPortal(
          <div
            className="pointer-events-auto flex items-center gap-3 rounded border border-[#20211f]/30 bg-[#f5f1e8] px-4 py-2 text-sm text-[#20211f] shadow-lg"
            data-curtain-ui
            role="status"
            style={{
              position: 'fixed',
              left: '50%',
              top: 64,
              transform: 'translateX(-50%)',
              zIndex: 70,
            }}
          >
            <span>Close the Curtain to continue.</span>
            <button
              className="rounded border border-[#20211f]/30 bg-white px-3 py-1 text-xs font-medium hover:bg-[#f5f1e8]"
              onClick={close}
              type="button"
            >
              Close Curtain
            </button>
          </div>,
          document.body,
        )}
      {mounted &&
        working &&
        createPortal(
          <div
            className="pointer-events-auto flex items-center gap-3 rounded border border-[#20211f]/30 bg-[#f5f1e8] px-4 py-3 text-sm text-[#20211f] shadow-lg"
            data-curtain-ui
            role="status"
            style={{
              position: 'fixed',
              left: '50%',
              top: '40%',
              transform: 'translateX(-50%)',
              zIndex: 70,
            }}
          >
            <span>Rendering your photo. This can take a couple of minutes.</span>
            <button
              className="rounded border border-[#20211f]/30 bg-white px-3 py-1 text-xs font-medium hover:bg-[#f5f1e8]"
              onClick={close}
              type="button"
            >
              Cancel
            </button>
          </div>,
          document.body,
        )}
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
          <div
            onContextMenu={(event) => event.preventDefault()}
            onPointerDown={(event) => event.stopPropagation()}
            style={{ position: 'absolute', inset: 0, pointerEvents: 'auto' }}
          />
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
            data-curtain-ui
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
            <div
              style={{ width: 3, height: '100%', background: '#fff', boxShadow: '0 0 6px #0008' }}
            />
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
              left: 12,
              bottom: 12,
              fontSize: 11,
              color: '#fff',
              textShadow: '0 1px 3px #000',
            }}
          >
            Live view ← → {shot.kind === 'photo' ? 'Photo render' : 'High resolution'}
          </div>
        </div>
      )}
    </>
  )
}

/** Buttons and panels that must do nothing while the curtain is open. */
export function CurtainFreeze({ children }: { children: ReactNode }) {
  const frozen = useCurtainOpen()
  return (
    <div inert={frozen} style={{ display: 'contents' }}>
      {children}
    </div>
  )
}

function LookChoice<T extends string>({
  label,
  options,
  value,
  onPick,
}: {
  label: string
  options: readonly { id: T; label: string }[]
  value: T
  onPick: (id: T) => void
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="font-medium">{label}</span>
      <div className="flex flex-wrap gap-1">
        {options.map((option) => (
          <button
            aria-pressed={option.id === value}
            className={`rounded border px-2 py-1 ${option.id === value ? 'border-[#20211f] bg-[#20211f] text-[#f5f1e8]' : 'border-[#20211f]/30 bg-white hover:bg-[#f5f1e8]'}`}
            key={option.id}
            onClick={() => onPick(option.id)}
            type="button"
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  )
}
