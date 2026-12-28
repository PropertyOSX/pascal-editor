'use client'

import { Box, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { curtainState } from '@/lib/curtain-state'
import { type Render, renderDate, renderFile } from '@/lib/renders'
import { RenderViewer } from './render-viewer'

/** The way into everything the customer has made in 3D, from a room or from their property page. */
export function RenderGalleryButton({
  className,
  sceneId,
  staff = false,
}: {
  className?: string
  sceneId?: string
  staff?: boolean
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className={className} onClick={() => setOpen(true)} type="button">
        {staff ? "Customer's 3D rooms" : 'My 3D rooms'}
      </button>
      {open && <Gallery onClose={() => setOpen(false)} sceneId={sceneId} staff={staff} />}
    </>
  )
}

function Gallery({
  sceneId,
  staff,
  onClose,
}: {
  sceneId?: string
  staff: boolean
  onClose: () => void
}) {
  const [renders, setRenders] = useState<Render[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [everyRoom, setEveryRoom] = useState(!sceneId)
  const [viewing, setViewing] = useState<Render | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const dialog = useRef<HTMLDivElement>(null)
  const viewed = viewing !== null

  const load = useCallback(async () => {
    try {
      const reply = await fetch(`/api/renders${staff ? '?staff=1' : ''}`, { cache: 'no-store' })
      const body = (await reply.json()) as { renders?: Render[]; error?: string }
      if (!reply.ok || !body.renders) throw new Error(body.error)
      setRenders(body.renders)
      setError(null)
    } catch (failure) {
      setError((failure as Error).message || 'Your 3D rooms could not be opened. Please try again.')
    }
  }, [staff])
  useEffect(() => void load(), [load])

  useEffect(() => {
    if (viewed) return
    curtainState.set(true)
    dialog.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
      if (['Tab', 'Enter', ' '].includes(event.key)) return
      event.stopImmediatePropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      curtainState.set(false)
    }
  }, [onClose, viewed])

  const remove = async (render: Render) => {
    const reply = await fetch(`/api/renders/${render.id}`, { method: 'DELETE' }).catch(() => null)
    setDeleting(null)
    if (reply?.ok) setRenders((old) => old?.filter((other) => other.id !== render.id) ?? null)
    else setError('That could not be deleted. Please try again.')
  }
  const closeViewer = useCallback(() => setViewing(null), [])

  if (viewing)
    return <RenderViewer onClose={closeViewer} onThumb={load} render={viewing} staff={staff} />
  const here = renders?.filter((render) => render.sceneId === sceneId) ?? []
  const shown = everyRoom ? (renders ?? []) : here
  return createPortal(
    <div className="pointer-events-auto fixed inset-0 z-[70] flex bg-black/55 sm:p-4">
      <div
        aria-label="3D rooms"
        aria-modal="true"
        className="m-auto flex h-full max-h-[860px] w-full max-w-[1100px] flex-col overflow-hidden bg-[#f5f1e8] text-[#20211f] shadow-2xl outline-none sm:rounded-xl"
        ref={dialog}
        role="dialog"
        tabIndex={-1}
      >
        <header className="flex shrink-0 flex-wrap items-center gap-2 border-[#20211f]/15 border-b px-4 py-3">
          <h2 className="mr-3 font-semibold text-lg">
            {staff ? "Customer's 3D rooms" : 'My 3D rooms'}
          </h2>
          {sceneId && (
            <nav className="flex gap-1">
              {([false, true] as const).map((every) => (
                <button
                  aria-pressed={everyRoom === every}
                  className="rounded-lg px-3 py-1.5 text-sm hover:bg-white aria-pressed:bg-white aria-pressed:font-medium"
                  key={String(every)}
                  onClick={() => setEveryRoom(every)}
                  type="button"
                >
                  {every ? 'All rooms' : 'This room'}
                  {renders ? ` (${every ? renders.length : here.length})` : ''}
                </button>
              ))}
            </nav>
          )}
          <button
            aria-label="Close"
            className="ml-auto rounded-lg p-2 hover:bg-white"
            onClick={onClose}
            type="button"
          >
            <X className="h-5 w-5" />
          </button>
        </header>
        {error && (
          <p className="px-4 pt-3 text-red-700 text-sm" role="alert">
            {error}
          </p>
        )}
        {!renders && !error && <p className="m-auto text-sm">Opening your 3D rooms…</p>}
        {renders && shown.length === 0 && (
          <p className="m-auto max-w-sm p-6 text-center text-sm">
            Nothing here yet. Open a room and press 3D walkthrough, and it is kept here when it is
            ready.
          </p>
        )}
        <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-1 gap-4 overflow-y-auto p-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((render) => (
            <article className="overflow-hidden rounded-xl bg-white" key={render.id}>
              <button
                aria-label={`Open ${render.room}, ${renderDate(render)}`}
                className="block aspect-[3/2] w-full bg-[#d9d6cf]"
                onClick={() => setViewing(render)}
                type="button"
              >
                {render.thumb || render.kind === 'photo' ? (
                  <img
                    alt=""
                    className="h-full w-full object-cover"
                    loading="lazy"
                    src={renderFile(render, render.thumb ? 'thumb' : 'picture', { staff })}
                  />
                ) : (
                  <Box className="m-auto h-10 w-10 text-[#20211f]/40" />
                )}
              </button>
              <div className="flex items-center gap-2 p-3">
                <div className="min-w-0 flex-1">
                  <h3 className="truncate font-medium text-sm">{render.room}</h3>
                  <p className="text-[#20211f]/65 text-xs">
                    {render.kind === 'photo' ? 'Photo' : '3D room'} · {renderDate(render)}
                  </p>
                </div>
                {!staff && deleting === render.id && (
                  <button
                    className="rounded-lg px-2 py-1 text-xs hover:bg-[#f5f1e8]"
                    onClick={() => setDeleting(null)}
                    type="button"
                  >
                    Keep it
                  </button>
                )}
                {!staff && (
                  <button
                    className={`rounded-lg px-2 py-1 text-xs hover:bg-[#f5f1e8] ${deleting === render.id ? 'text-red-700' : ''}`}
                    onClick={() =>
                      deleting === render.id ? void remove(render) : setDeleting(render.id)
                    }
                    type="button"
                  >
                    {deleting === render.id ? 'Delete for good' : 'Delete'}
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  )
}
