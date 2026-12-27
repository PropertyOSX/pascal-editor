'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { curtainState } from '@/lib/curtain-state'

// Kept outside the app, like the catalogue's showroom pictures: the studio is close to Amplify's size limit.
const PAGE =
  process.env.NEXT_PUBLIC_WALKTHROUGH_URL ||
  'https://raw.githubusercontent.com/PropertyOSX/pascal-editor/propertyos/customer-mode/showrooms/room-3d/index.html'

const BUTTON =
  'rounded border border-[#20211f]/30 bg-[#f5f1e8] px-3 py-1 text-xs font-medium text-[#20211f] hover:bg-white'

/** Opens the photoreal 3D room over the studio. It shows one sample room, not the customer's own. */
export function Walkthrough() {
  const [open, setOpen] = useState(false)
  const [page, setPage] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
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

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` retries a failed download.
  useEffect(() => {
    if (!open || page) return
    const controller = new AbortController()
    setFailed(false)
    fetch(PAGE, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`Walkthrough page: ${response.status}`)
        return response.text()
      })
      .then(setPage)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [open, page, attempt])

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
    open ? (
      <div
        aria-label="3D walkthrough"
        aria-modal="true"
        className="pointer-events-auto flex flex-col bg-[#d9d6cf] text-[#20211f]"
        role="dialog"
        style={{ position: 'fixed', inset: 0, zIndex: 80 }}
      >
        <div className="flex items-center justify-between gap-3 bg-[#f5f1e8] px-4 py-2 text-sm">
          <span>
            <strong>3D walkthrough</strong> · Sample room, not your own design
          </span>
          <button className={BUTTON} onClick={close} ref={closeRef} type="button">
            Back to my room
          </button>
        </div>
        {page ? (
          <iframe
            className="min-h-0 w-full flex-1 border-0"
            sandbox="allow-scripts"
            srcDoc={page}
            title="Sample room in 3D"
          />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3" role="status">
            {failed ? (
              <>
                <span>The 3D room could not be loaded.</span>
                <button
                  className={BUTTON}
                  onClick={() => setAttempt((value) => value + 1)}
                  type="button"
                >
                  Try again
                </button>
              </>
            ) : (
              <span>Loading the 3D room…</span>
            )}
          </div>
        )}
      </div>
    ) : (
      <div
        className="pointer-events-auto"
        style={{ position: 'fixed', right: 16, top, zIndex: 60 }}
      >
        <button className={BUTTON} onClick={() => setOpen(true)} type="button">
          3D walkthrough
        </button>
      </div>
    ),
    document.body,
  )
}
