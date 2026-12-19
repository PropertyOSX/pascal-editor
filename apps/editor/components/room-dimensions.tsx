'use client'

import {
  type AnyNode,
  type AnyNodeId,
  runAsSingleSceneHistoryStep,
  runWithoutNodeWriteLock,
  useScene,
} from '@pascal-app/core'
import { type FormEvent, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { VIEW_EVENT } from '@/components/customer-camera'
import type { RoomInfo } from '@/lib/property-rooms'
import { roomLevelId } from '@/lib/room-level'
import { parseRoomDims, planRoomResize, ROOM_LIMITS, type RoomDims } from '@/lib/room-resize'

/** The room's size as the scene holds it now, so an undo or a remote change is followed too. */
export function useLiveRoom(initial: RoomInfo | undefined): RoomInfo | undefined {
  const stored = useScene((state) => {
    const site = state.nodes[state.rootNodeIds[0] as AnyNodeId]
    const room = (site?.metadata as { propertyRoom?: Partial<RoomInfo> } | undefined)?.propertyRoom
    return room ? `${room.width}|${room.length}|${room.height}` : null
  })
  return useMemo(() => {
    if (!initial || !stored) return initial
    const [width, length, height] = stored.split('|').map(Number)
    return Number.isFinite(width! + length! + height!)
      ? { ...initial, width: width!, length: length!, height: height! }
      : initial
  }, [stored, initial])
}

function applyResize(current: RoomDims, next: RoomDims) {
  const { nodes, rootNodeIds } = useScene.getState()
  const siteId = rootNodeIds[0]
  const levelId = roomLevelId(nodes as never)
  if (!siteId || !levelId) throw new Error('The room is not loaded yet.')
  const writes = planRoomResize({
    nodes: nodes as never,
    siteId,
    levelId,
    current,
    next,
  })
  runAsSingleSceneHistoryStep(useScene, () =>
    runWithoutNodeWriteLock(() =>
      useScene.getState().updateNodes(writes as { id: AnyNodeId; data: Partial<AnyNode> }[]),
    ),
  )
}

const FIELDS = [
  { key: 'length', label: 'Length' },
  { key: 'width', label: 'Width' },
  { key: 'height', label: 'Ceiling height' },
] as const

function DimensionsDialog({ room, onClose }: { room: RoomInfo; onClose: () => void }) {
  const [values, setValues] = useState<Record<keyof RoomDims, string>>({
    length: String(room.length),
    width: String(room.width),
    height: String(room.height),
  })
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const parsed = parseRoomDims(values)
    if (!parsed.ok) {
      setError(parsed.error)
      return
    }
    try {
      applyResize(room, parsed.dims)
      // Frame the whole room again: it is a different size now.
      window.dispatchEvent(new CustomEvent(VIEW_EVENT, { detail: 'room' }))
      onClose()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The room could not be resized.')
    }
  }

  return createPortal(
    <div
      className="dark fixed inset-0 z-[200] flex items-center justify-center bg-black/50"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <form
        aria-label="Room dimensions"
        className="w-80 rounded-xl border border-border bg-popover p-5 text-popover-foreground shadow-2xl"
        onSubmit={submit}
      >
        <h2 className="font-semibold text-sm">Room dimensions</h2>
        <p className="mt-1 text-muted-foreground text-xs">
          Inside measurements, in metres. Furniture outside the new walls moves back in.
        </p>
        <div className="mt-4 flex flex-col gap-3">
          {FIELDS.map(({ key, label }) => (
            <label className="flex items-center justify-between gap-3 text-xs" key={key}>
              <span>{label}</span>
              <span className="flex items-center gap-1.5">
                <input
                  aria-label={`${label} in metres`}
                  className="w-24 rounded-lg border border-input bg-background px-2 py-1.5 text-right text-sm"
                  inputMode="decimal"
                  onChange={(event) => {
                    setError(null)
                    setValues((previous) => ({ ...previous, [key]: event.target.value }))
                  }}
                  value={values[key]}
                />
                <span className="w-3 text-muted-foreground">m</span>
              </span>
            </label>
          ))}
        </div>
        <p className="mt-2 text-muted-foreground text-xs">
          Length and width {ROOM_LIMITS.width.min}–{ROOM_LIMITS.width.max} m, ceiling{' '}
          {ROOM_LIMITS.height.min}–{ROOM_LIMITS.height.max} m.
        </p>
        {error && (
          <p className="mt-2 font-medium text-destructive text-xs" role="alert">
            {error}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button
            className="rounded-lg border border-border px-3 py-1.5 font-medium text-xs hover:bg-accent"
            onClick={onClose}
            type="button"
          >
            Cancel
          </button>
          <button
            className="rounded-lg bg-primary px-3 py-1.5 font-medium text-primary-foreground text-xs hover:bg-primary/90"
            type="submit"
          >
            Apply
          </button>
        </div>
      </form>
    </div>,
    document.body,
  )
}

export function RoomDimensionsButton({ room }: { room: RoomInfo }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        className="rounded px-2 py-1 font-medium text-xs hover:bg-accent"
        onClick={() => setOpen(true)}
        type="button"
      >
        Edit room dimensions
      </button>
      {open && <DimensionsDialog onClose={() => setOpen(false)} room={room} />}
    </>
  )
}
