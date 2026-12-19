'use client'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

type Revision = { version: number; createdAt: string; authorKind: string; sizeBytes: number }

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })

function HistoryDialog({ sceneId, onClose }: { sceneId: string; onClose: () => void }) {
  const [revisions, setRevisions] = useState<Revision[] | null>(null)
  const [choice, setChoice] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    let alive = true
    fetch(`/api/scenes/${encodeURIComponent(sceneId)}/revisions`)
      .then(async (response) => {
        if (!response.ok) throw new Error('The saved versions could not be loaded.')
        return (await response.json()) as { revisions: Revision[] }
      })
      .then((body) => alive && setRevisions(body.revisions))
      .catch((caught) => alive && setError(caught instanceof Error ? caught.message : 'Failed.'))
    return () => {
      alive = false
    }
  }, [sceneId])

  const restore = async (version: number) => {
    setBusy(true)
    setError(null)
    try {
      const response = await fetch(`/api/scenes/${encodeURIComponent(sceneId)}/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version }),
      })
      if (!response.ok) throw new Error('That version could not be restored. Try again.')
      // The room on screen is now an older copy of the saved one: load it afresh.
      location.reload()
    } catch (caught) {
      setBusy(false)
      setError(caught instanceof Error ? caught.message : 'Failed.')
    }
  }

  return createPortal(
    <div
      className="dark fixed inset-0 z-[200] flex items-center justify-center bg-black/50"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section
        aria-label="Version history"
        className="flex max-h-[80vh] w-96 flex-col rounded-xl border border-border bg-popover p-5 text-popover-foreground shadow-2xl"
      >
        <h2 className="font-semibold text-sm">Version history</h2>
        <p className="mt-1 text-muted-foreground text-xs">
          Every save is kept. Restoring brings an earlier version back and keeps today's as well.
        </p>
        <ul className="mt-3 flex min-h-0 flex-col gap-1 overflow-y-auto">
          {revisions === null && !error && (
            <li className="text-muted-foreground text-xs">Loading…</li>
          )}
          {revisions?.map((revision, index) => (
            <li
              className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs hover:bg-accent"
              key={revision.version}
            >
              <span>
                <span className="font-medium">Version {revision.version}</span>
                <span className="block text-muted-foreground">{when(revision.createdAt)}</span>
              </span>
              {index === 0 ? (
                <span className="text-muted-foreground">Current</span>
              ) : choice === revision.version ? (
                <span className="flex gap-1.5">
                  <button
                    className="rounded-lg border border-border px-2 py-1 font-medium hover:bg-accent"
                    disabled={busy}
                    onClick={() => setChoice(null)}
                    type="button"
                  >
                    Cancel
                  </button>
                  <button
                    className="rounded-lg bg-primary px-2 py-1 font-medium text-primary-foreground hover:bg-primary/90"
                    disabled={busy}
                    onClick={() => void restore(revision.version)}
                    type="button"
                  >
                    {busy ? 'Restoring…' : 'Restore'}
                  </button>
                </span>
              ) : (
                <button
                  className="rounded-lg border border-border px-2 py-1 font-medium hover:bg-accent"
                  onClick={() => setChoice(revision.version)}
                  type="button"
                >
                  Restore this
                </button>
              )}
            </li>
          ))}
        </ul>
        {error && (
          <p className="mt-2 font-medium text-destructive text-xs" role="alert">
            {error}
          </p>
        )}
        <div className="mt-4 flex justify-end">
          <button
            className="rounded-lg border border-border px-3 py-1.5 font-medium text-xs hover:bg-accent"
            onClick={onClose}
            type="button"
          >
            Close
          </button>
        </div>
      </section>
    </div>,
    document.body,
  )
}

export function VersionHistoryButton({ sceneId }: { sceneId: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        className="rounded px-2 py-1 font-medium text-xs hover:bg-accent"
        onClick={() => setOpen(true)}
        type="button"
      >
        Version history
      </button>
      {open && <HistoryDialog onClose={() => setOpen(false)} sceneId={sceneId} />}
    </>
  )
}
