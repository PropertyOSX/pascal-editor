'use client'

import { Download, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { curtainState } from '@/lib/curtain-state'
import { fileName, type Render, renderDate, renderFile, zip } from '@/lib/renders'

export const BAR_BUTTON =
  'inline-flex items-center gap-1.5 rounded border border-[#20211f]/30 bg-[#f5f1e8] px-3 py-1 text-xs font-medium text-[#20211f] hover:bg-white disabled:opacity-60'
const MENU_ITEM = 'block w-full rounded px-3 py-2 text-left hover:bg-[#f5f1e8]'

type Shots = {
  picture?: string
  ready?: boolean
  error?: string
  shots?: { name: string; blob: Blob }[]
}

function save(blob: Blob, name: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}

/** One finished 3D room or photo, full screen, with ways to keep it. */
export function RenderViewer({
  render,
  staff = false,
  onClose,
  onThumb,
  onAgain,
}: {
  render: Render
  staff?: boolean
  onClose: () => void
  onThumb?: () => void
  onAgain?: () => void
}) {
  const [menu, setMenu] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const frame = useRef<HTMLIFrameElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const room = render.kind === 'walkthrough'
  const name = fileName(render.room)

  // The studio underneath ignores shortcuts while this covers it.
  useEffect(() => {
    curtainState.set(true)
    closeRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
      if (['Tab', 'Enter', ' '].includes(event.key)) return
      event.stopImmediatePropagation()
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      curtainState.set(false)
    }
  }, [onClose])

  const ask = useCallback((picture: 'view' | 'all' | 'thumb') => {
    // The page runs sealed off, with no address of its own to name here.
    frame.current?.contentWindow?.postMessage({ picture }, '*')
  }, [])

  useEffect(() => {
    if (!room) return
    const onMessage = async (event: MessageEvent<Shots>) => {
      if (event.source !== frame.current?.contentWindow || !event.data) return
      const { picture, shots, error: failed } = event.data
      if (event.data.ready) {
        setReady(true)
        if (!render.thumb && !staff) ask('thumb')
        return
      }
      if (picture === 'thumb') {
        const small = shots?.[0]?.blob
        if (!small) return
        const saved = await fetch(renderFile(render, 'thumb'), {
          method: 'POST',
          body: small,
        }).catch(() => null)
        if (saved?.ok) onThumb?.()
        return
      }
      setBusy(null)
      if (failed || !shots?.length) return setError(failed ?? 'The picture could not be saved.')
      if (picture === 'view') return save(shots[0]!.blob, `${name}.jpg`)
      const files = await Promise.all(
        shots.map(async (shot) => ({
          name: `${fileName(render.room, shot.name)}.jpg`,
          bytes: new Uint8Array(await shot.blob.arrayBuffer()),
        })),
      )
      save(zip(files), `${name} - all views.zip`)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [room, render, staff, name, ask, onThumb])

  const picture = (kind: 'view' | 'all') => {
    setMenu(false)
    setError(null)
    setBusy(kind === 'all' ? 'Taking six pictures…' : 'Taking the picture…')
    ask(kind)
  }

  return createPortal(
    <div
      aria-label={room ? '3D room' : 'Photo'}
      aria-modal="true"
      className="pointer-events-auto flex flex-col bg-[#d9d6cf] text-[#20211f]"
      role="dialog"
      style={{ position: 'fixed', inset: 0, zIndex: 80 }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#f5f1e8] px-4 py-2 text-sm">
        <span>
          <strong>{render.room}</strong> · {renderDate(render)}
        </span>
        <span className="relative flex flex-wrap items-center gap-2">
          {error && (
            <span className="text-red-700 text-xs" role="alert">
              {error}
            </span>
          )}
          {room ? (
            <button
              aria-expanded={menu}
              aria-haspopup="menu"
              className={BAR_BUTTON}
              disabled={busy !== null}
              onClick={() => setMenu(!menu)}
              type="button"
            >
              <Download className="h-3.5 w-3.5" /> {busy ?? 'Download'}
            </button>
          ) : (
            <a className={BAR_BUTTON} href={renderFile(render, 'picture', { staff, saveAs: name })}>
              <Download className="h-3.5 w-3.5" /> Download
            </a>
          )}
          {onAgain && (
            <button className={BAR_BUTTON} onClick={onAgain} type="button">
              Make it again
            </button>
          )}
          <button className={BAR_BUTTON} onClick={onClose} ref={closeRef} type="button">
            <X className="h-3.5 w-3.5" /> Close
          </button>
          {menu && (
            <div
              className="absolute top-full right-0 z-10 mt-1 w-72 rounded-lg bg-white p-1 text-sm shadow-xl"
              role="menu"
            >
              <button
                className={MENU_ITEM}
                disabled={!ready}
                onClick={() => picture('view')}
                role="menuitem"
                type="button"
              >
                Picture of this view
                <span className="block text-[#20211f]/65 text-xs">Large JPG</span>
              </button>
              <button
                className={MENU_ITEM}
                disabled={!ready}
                onClick={() => picture('all')}
                role="menuitem"
                type="button"
              >
                Pictures of all six views
                <span className="block text-[#20211f]/65 text-xs">Large JPGs in one zip file</span>
              </button>
              <a
                className={MENU_ITEM}
                href={renderFile(render, 'page', { staff, saveAs: `${name} in 3D` })}
                onClick={() => setMenu(false)}
                role="menuitem"
              >
                The 3D room itself
                <span className="block text-[#20211f]/65 text-xs">
                  Opens in any web browser, even offline. Good for sending to someone.
                </span>
              </a>
            </div>
          )}
        </span>
      </div>
      {room ? (
        <iframe
          className="min-h-0 w-full flex-1 border-0"
          ref={frame}
          sandbox="allow-scripts"
          src={renderFile(render, 'page', { staff })}
          title={`${render.room} in 3D`}
        />
      ) : (
        <img
          alt={render.room}
          className="min-h-0 w-full flex-1 object-contain"
          src={renderFile(render, 'picture', { staff })}
        />
      )}
    </div>,
    document.body,
  )
}
