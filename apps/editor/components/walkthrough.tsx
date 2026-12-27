'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { curtainState } from '@/lib/curtain-state'
import { photoExporter } from '@/lib/photo-export'
import {
  DEFAULT_PHOTO_LOOK,
  PhotoCancelled,
  PhotoNotConnected,
  renderJobStatus,
  startRenderJob,
  walkthroughUrl,
} from '@/lib/photo-render'

const POLL_MS = 5000
/** The service deletes finished rooms after a day. */
const KEEP_MS = 23 * 60 * 60_000
const MAX_FAILED_CHECKS = 6

const BUTTON =
  'rounded border border-[#20211f]/30 bg-[#f5f1e8] px-3 py-1 text-xs font-medium text-[#20211f] hover:bg-white disabled:opacity-60'

type Job = { id: string; madeAt: number; ready: boolean }
type Stage = 'idle' | 'sending' | 'making' | 'ready'

const storageKey = (sceneId: string) => `walkthrough:${sceneId}`

function readJob(sceneId: string): Job | null {
  try {
    const job = JSON.parse(localStorage.getItem(storageKey(sceneId)) ?? 'null') as Job | null
    return job && typeof job.id === 'string' && Date.now() - job.madeAt < KEEP_MS ? job : null
  } catch {
    return null
  }
}

function writeJob(sceneId: string, job: Job | null) {
  try {
    if (job) localStorage.setItem(storageKey(sceneId), JSON.stringify(job))
    else localStorage.removeItem(storageKey(sceneId))
  } catch {
    // Private browsing: the room still opens, it is only forgotten on reload.
  }
}

/**
 * Turns the customer's own room into a photoreal 3D page they can spin and walk through. The render
 * service works out the light while they carry on designing; the page opens when it is ready.
 */
export function Walkthrough({ sceneId }: { sceneId: string }) {
  const [stage, setStage] = useState<Stage>('idle')
  const [job, setJob] = useState<Job | null>(null)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [top, setTop] = useState<number | null>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  // Sit on the same row as the wall buttons, at the right-hand edge of the page.
  useEffect(() => {
    const place = () => {
      const row = document.querySelector('[data-customer-toolbar]')?.getBoundingClientRect()
      setTop(row ? Math.max(4, row.top + (row.height - 28) / 2) : 12)
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [])

  // Pick up where they left off after a reload.
  useEffect(() => {
    const saved = readJob(sceneId)
    setJob(saved)
    setStage(saved ? (saved.ready ? 'ready' : 'making') : 'idle')
  }, [sceneId])

  const make = useCallback(async () => {
    const exporter = photoExporter.get()
    if (!exporter) {
      setError('The 3D view is not ready yet.')
      return
    }
    setOpen(false)
    setError(null)
    setProgress(0)
    setStage('sending')
    try {
      const pose = exporter.pose()
      const glb = await exporter.exportRoom()
      const id = await startRenderJob(
        {
          glb,
          pose,
          width: 1280,
          height: 720,
          sceneId,
          look: DEFAULT_PHOTO_LOOK,
          kind: 'walkthrough',
        },
        { fetch: (input, init) => fetch(input, init) },
        new AbortController().signal,
      )
      const next = { id, madeAt: Date.now(), ready: false }
      writeJob(sceneId, next)
      setJob(next)
      setStage('making')
    } catch (caught) {
      setStage(readJob(sceneId)?.ready ? 'ready' : 'idle')
      setError(
        caught instanceof PhotoNotConnected
          ? '3D walkthrough is not connected yet.'
          : caught instanceof Error
            ? caught.message
            : 'Could not send your room.',
      )
    }
  }, [sceneId])

  const pending = stage === 'making' ? job?.id : undefined
  useEffect(() => {
    if (!(pending && job)) return
    const controller = new AbortController()
    let failedChecks = 0
    let timer: ReturnType<typeof setTimeout>
    const stop = (message: string) => {
      writeJob(sceneId, null)
      setJob(null)
      setStage('idle')
      setError(message)
    }
    const check = async () => {
      try {
        const status = await renderJobStatus(
          pending,
          { fetch: (input, init) => fetch(input, init) },
          controller.signal,
        )
        failedChecks = 0
        if (status.state === 'failed') return stop(status.error || 'The 3D room could not be made.')
        if (status.state === 'done') {
          const done = { ...job, ready: true }
          writeJob(sceneId, done)
          setJob(done)
          setStage('ready')
          return
        }
        setProgress(status.progress ?? 0)
      } catch (caught) {
        if (controller.signal.aborted || caught instanceof PhotoCancelled) return
        failedChecks++
        if (failedChecks >= MAX_FAILED_CHECKS) return stop('Lost contact with the 3D service.')
      }
      timer = setTimeout(check, POLL_MS)
    }
    void check()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [pending, job, sceneId])

  const close = useCallback(() => setOpen(false), [])

  // The studio underneath ignores shortcuts while the walkthrough covers it.
  useEffect(() => {
    if (!open) return
    curtainState.set(true)
    closeRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
      if (['Tab', 'Enter', ' '].includes(event.key)) return
      event.stopImmediatePropagation()
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      curtainState.set(false)
    }
  }, [open, close])

  if (top === null) return null

  return createPortal(
    open && job?.ready ? (
      <div
        aria-label="3D walkthrough"
        aria-modal="true"
        className="pointer-events-auto flex flex-col bg-[#d9d6cf] text-[#20211f]"
        role="dialog"
        style={{ position: 'fixed', inset: 0, zIndex: 80 }}
      >
        <div className="flex items-center justify-between gap-3 bg-[#f5f1e8] px-4 py-2 text-sm">
          <span>
            <strong>Your room in 3D</strong> · made{' '}
            {new Date(job.madeAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </span>
          <span className="flex gap-2">
            <button className={BUTTON} onClick={() => void make()} type="button">
              Make it again
            </button>
            <button className={BUTTON} onClick={close} ref={closeRef} type="button">
              Back to my room
            </button>
          </span>
        </div>
        <iframe
          className="min-h-0 w-full flex-1 border-0"
          sandbox="allow-scripts"
          src={walkthroughUrl(job.id)}
          title="Your room in 3D"
        />
      </div>
    ) : (
      <div
        className="pointer-events-auto flex items-center gap-2"
        style={{ position: 'fixed', right: 16, top, zIndex: 60 }}
      >
        {error && (
          <span className="max-w-60 text-destructive text-xs" role="alert">
            {error}
          </span>
        )}
        {stage === 'sending' || stage === 'making' ? (
          <span className={BUTTON} role="status">
            {stage === 'sending'
              ? 'Sending your room…'
              : progress > 0
                ? `Making your 3D room… ${Math.round(progress * 100)}%`
                : 'Your 3D room is waiting to start…'}
          </span>
        ) : (
          <button
            className={BUTTON}
            onClick={() => (stage === 'ready' ? setOpen(true) : void make())}
            title={
              stage === 'ready'
                ? undefined
                : 'Makes this room in realistic 3D. It takes a while, so you can carry on designing.'
            }
            type="button"
          >
            {stage === 'ready' ? 'Open my 3D room' : '3D walkthrough'}
          </button>
        )}
      </div>
    ),
    document.body,
  )
}
