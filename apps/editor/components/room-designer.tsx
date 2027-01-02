'use client'

import { useScene } from '@pascal-app/core'
import { Sparkles, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { FeaturePicture } from '@/components/feature-picture'
import { designRoom, fillable, type PlannedFinish, ROOM_TYPES } from '@/lib/auto-room'
import { formatPence, priceText } from '@/lib/basket'
import type { RoomInfo } from '@/lib/property-rooms'
import { applyRoomDesign } from '@/lib/room-changes'
import { finishFittingPence } from '@/lib/room-finishes'
import { usePrices, usePublishedCatalogue } from '@/lib/use-published-catalogue'
import { BAR_BUTTON } from './render-viewer'

const SURFACES = { wall: 'Walls', floor: 'Floor', ceiling: 'Ceiling' } as const
const cm = (metres = 0) => Math.round(metres * 100)
const FIELD = 'mt-1 w-full rounded-lg border border-white/15 bg-zinc-900 px-3 py-2 text-sm'

/** Fills or designs the room from approved products. It shows its plan and the price first; nothing changes until it is put in. */
export function RoomDesigner({ room }: { room: RoomInfo }) {
  const { assets, styles } = usePublishedCatalogue()
  const [open, setOpen] = useState(false)
  const ready = useMemo(() => fillable(assets).length > 0, [assets])
  // Until Cocoon has products a person has approved for this, there is nothing to fill a room with.
  if (!ready) return null
  return (
    <>
      <button
        aria-haspopup="dialog"
        aria-label={styles.length ? 'Design my room' : 'Fill my room'}
        className={`${BAR_BUTTON} -my-1 ml-auto shrink-0 whitespace-nowrap`}
        onClick={() => setOpen(true)}
        type="button"
      >
        <Sparkles className="h-3.5 w-3.5" />{' '}
        {/* On a phone the basket beside it needs the space. */}
        <span className="hidden sm:inline">
          {styles.length ? 'Design my room' : 'Fill my room'}
        </span>
      </button>
      {open && createPortal(<Planner onClose={() => setOpen(false)} room={room} />, document.body)}
    </>
  )
}

function Planner({ room, onClose }: { room: RoomInfo; onClose: () => void }) {
  const { assets, features, materials, styles } = usePublishedCatalogue()
  const prices = usePrices()
  const nodes = useScene((state) => state.nodes)
  const [roomType, setRoomType] = useState('living_room')
  const [styleId, setStyleId] = useState('')
  const [budget, setBudget] = useState('')
  const [surfaces, setSurfaces] = useState(true)
  const [fitted, setFitted] = useState(true)
  const [variant, setVariant] = useState(0)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const pounds = Number(budget.replace(/[£,\s]/g, ''))
  const wrong = budget.trim() !== '' && !(Number.isFinite(pounds) && pounds > 0)
  const planned = useMemo(
    () =>
      wrong
        ? null
        : designRoom({
            room,
            nodes,
            assets,
            materials: surfaces ? materials : null,
            features: fitted ? features : null,
            roomType,
            style: styles.find((one) => one.id === styleId) ?? null,
            budgetPence: budget.trim() ? Math.round(pounds * 100) : null,
            variant,
            priceOf: prices.item,
            featurePence: prices.feature,
            finishPence: (surface) => finishFittingPence(nodes, room, surface),
          }),
    [
      room,
      nodes,
      assets,
      materials,
      surfaces,
      features,
      fitted,
      roomType,
      styles,
      styleId,
      budget,
      pounds,
      wrong,
      variant,
      prices,
    ],
  )
  const skipped = planned?.skipped
  const nothing = !planned?.feature && !planned?.items.length && !planned?.finishes.length
  const change = (apply: () => void) => {
    apply()
    setVariant(0)
  }
  return (
    <div
      className="dark pointer-events-auto fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4 text-sm text-zinc-100"
      onClick={onClose}
      role="presentation"
    >
      <div
        aria-label="Design my room"
        aria-modal="true"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl bg-zinc-950 p-5 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-semibold text-base">Design my room</h2>
          <button
            aria-label="Close"
            className="rounded p-1.5 hover:bg-white/10"
            onClick={onClose}
            type="button"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-xs text-zinc-400">
            What is the room?
            <select
              className={FIELD}
              onChange={(event) => change(() => setRoomType(event.target.value))}
              value={roomType}
            >
              {ROOM_TYPES.map((one) => (
                <option key={one.id} value={one.id}>
                  {one.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-zinc-400">
            Style
            <select
              className={FIELD}
              onChange={(event) => change(() => setStyleId(event.target.value))}
              value={styleId}
            >
              <option value="">Any, furniture only</option>
              {styles.map((one) => (
                <option key={one.id} value={one.id}>
                  {one.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-zinc-400">
            Budget (optional)
            <input
              className={FIELD}
              inputMode="decimal"
              onChange={(event) => change(() => setBudget(event.target.value))}
              placeholder="£"
              value={budget}
            />
          </label>
        </div>
        {styleId && (
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs">
            <label className="flex items-center gap-2">
              <input
                checked={surfaces}
                onChange={(event) => setSurfaces(event.target.checked)}
                type="checkbox"
              />
              Change the walls, floor and ceiling too
            </label>
            {features.length > 0 && (
              <label className="flex items-center gap-2">
                <input
                  checked={fitted}
                  onChange={(event) => setFitted(event.target.checked)}
                  type="checkbox"
                />
                Add a fitted feature
              </label>
            )}
          </div>
        )}
        <div className="mt-4 min-h-32 flex-1 overflow-auto border-white/10 border-t pt-3">
          {wrong && <p className="text-rose-300">Type the budget as a number of pounds.</p>}
          {planned && nothing && (
            <p className="text-zinc-400">Nothing to add to this room with these choices.</p>
          )}
          <ul className="divide-y divide-white/5">
            {planned?.feature && (
              <li className="flex items-center gap-3 py-2">
                <FeaturePicture
                  className="h-10 w-12 rounded bg-white"
                  feature={planned.feature.feature}
                />
                <span className="min-w-0 flex-1 truncate">
                  {planned.feature.feature.name}{' '}
                  <span className="text-zinc-400">
                    on {planned.feature.wall}, {cm(planned.feature.node.parameters.width)} ×{' '}
                    {cm(planned.feature.node.parameters.height)} cm, supply and fit
                  </span>
                </span>
                <span className="text-zinc-300">
                  {planned.feature.pence === null
                    ? 'Price on request'
                    : formatPence(planned.feature.pence)}
                </span>
              </li>
            )}
            {planned?.items.map((one) => (
              <li className="flex items-center gap-3 py-2" key={one.node.id}>
                <img
                  alt=""
                  className="h-10 w-12 rounded bg-white object-contain"
                  src={one.node.asset.thumbnail}
                />
                <span className="min-w-0 flex-1 truncate">{one.name}</span>
                <span className="text-zinc-300">{priceText(one.pence)}</span>
              </li>
            ))}
            {planned?.finishes.map((one: PlannedFinish) => (
              <li className="flex items-center gap-3 py-2" key={one.surface}>
                <span
                  className="h-10 w-12 rounded border border-white/10"
                  style={{ backgroundColor: one.material.previewColor }}
                />
                <span className="min-w-0 flex-1 truncate">
                  {SURFACES[one.surface]}: {one.material.label}
                </span>
                <span className="text-zinc-300">{priceText(one.pence)}</span>
              </li>
            ))}
          </ul>
          {!!skipped?.length && (
            <div className="mt-3 text-xs text-zinc-400">
              <p className="font-medium text-zinc-300">Left out</p>
              <ul>
                {skipped.map((one) => (
                  <li key={one.what}>
                    {one.what.charAt(0).toUpperCase() + one.what.slice(1)}: {one.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-white/10 border-t pt-3">
          <div>
            <div className="font-semibold">
              {planned?.unpriced && !planned.pence
                ? 'Price on request'
                : formatPence(planned?.pence ?? 0)}
            </div>
            <div className="text-[11px] text-zinc-400">
              {planned?.unpriced && planned.pence ? `plus ${planned.unpriced} on request. ` : ''}
              What is already in the room stays.
            </div>
          </div>
          <div className="flex gap-2">
            <button
              className="rounded-lg border border-white/20 px-3 py-2 text-xs hover:bg-white/10 disabled:opacity-40"
              disabled={nothing}
              onClick={() => setVariant((count) => count + 1)}
              type="button"
            >
              Show me another
            </button>
            <button
              className="rounded-lg bg-[#b69a65] px-4 py-2 font-medium text-[#20211f] text-xs disabled:opacity-40"
              disabled={nothing}
              onClick={() => {
                if (planned) applyRoomDesign(room, planned)
                onClose()
              }}
              type="button"
            >
              Put it in my room
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
