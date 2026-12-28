'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { photoExporter } from '@/lib/photo-export'
import {
  DEFAULT_PHOTO_LOOK,
  PhotoCancelled,
  PhotoNotConnected,
  renderJobStatus,
  startRenderJob,
} from '@/lib/photo-render'
import type { Render } from '@/lib/renders'
import { RenderGalleryButton } from './render-gallery'
import { BAR_BUTTON as BUTTON, RenderViewer } from './render-viewer'

const POLL_MS = 5000
/** How long this browser remembers a room it sent; finished ones are all in My 3D rooms. */
const KEEP_MS = 23 * 60 * 60_000
const MAX_FAILED_CHECKS = 6

type Job = { id: string; madeAt: number; render?: string }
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
export function Walkthrough({ sceneId, name }: { sceneId: string; name: string }) {
  const [stage, setStage] = useState<Stage>('idle')
  const [job, setJob] = useState<Job | null>(null)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [top, setTop] = useState<number | null>(null)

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
    // One that finished earlier is in My 3D rooms; only one still being made is worth watching.
    const saved = readJob(sceneId)
    const unfinished = saved && !saved.render ? saved : null
    setJob(unfinished)
    setStage(unfinished ? 'making' : 'idle')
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
      const next = { id, madeAt: Date.now() }
      writeJob(sceneId, next)
      setJob(next)
      setStage('making')
    } catch (caught) {
      setStage('idle')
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
        if (status.state === 'done' && status.render) {
          const done = { ...job, render: status.render }
          writeJob(sceneId, null)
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

  const close = useCallback(() => {
    setOpen(false)
    setStage('idle')
  }, [])

  const finished = useMemo<Render | null>(
    () =>
      job?.render
        ? {
            id: job.render,
            made: Number(job.render.split('.')[0]),
            kind: 'walkthrough',
            sceneId,
            thumb: false,
            room: name,
          }
        : null,
    [job, sceneId, name],
  )

  if (top === null) return null

  if (open && finished)
    return <RenderViewer onAgain={() => void make()} onClose={close} render={finished} />

  return createPortal(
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
          onClick={() => void make()}
          title="Makes this room, as it is now, in realistic 3D. It takes a few minutes, so you can carry on designing."
          type="button"
        >
          Make 3D room
        </button>
      )}
      {stage === 'ready' && (
        <button className={BUTTON} onClick={() => setOpen(true)} type="button">
          Your 3D room is ready: open it
        </button>
      )}
      <RenderGalleryButton className={BUTTON} sceneId={sceneId} />
    </div>,
    document.body,
  )
}
