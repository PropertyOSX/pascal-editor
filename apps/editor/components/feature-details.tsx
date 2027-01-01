'use client'

import { type MaterialCatalogItem, toLibraryMaterialRef, useScene } from '@pascal-app/core'
import { useMemo, useState } from 'react'
import { VIEW_EVENT } from '@/components/customer-camera'
import { roomWalls } from '@/lib/artwork-on-wall'
import { formatPence } from '@/lib/basket'
import type { FittedFeature } from '@/lib/feature'
import { fitFeature } from '@/lib/feature-fit'
import type { RoomInfo } from '@/lib/property-rooms'
import { placedOn, putFeature } from '@/lib/room-changes'
import { roomOutline } from '@/lib/room-shape'
import { usePrices } from '@/lib/use-published-catalogue'

const cm = (metres: number) => Math.round(metres * 100)

/** Turn to the wall it went on: one on the near side of the room is see-through until then. */
function lookAt(room: RoomInfo, index: number) {
  const { faces, sides } = roomOutline(room)
  const side = sides.findIndex((one) => one.id === faces[index]?.wall)
  if (side >= 0) window.dispatchEvent(new CustomEvent(VIEW_EVENT, { detail: side }))
}

/** A feature in the catalogue: its finishes, and each wall it fits with its size and price there. */
export function FeatureDetails({
  feature,
  room,
  materials,
  onPlaced,
}: {
  feature: FittedFeature
  room: RoomInfo
  materials: readonly MaterialCatalogItem[]
  onPlaced: () => void
}) {
  const nodes = useScene((state) => state.nodes)
  const prices = usePrices()
  const [slots, setSlots] = useState<Record<string, string>>({})
  const [refused, setRefused] = useState<string | null>(null)
  const walls = useMemo(
    () =>
      roomWalls(nodes, room).map((wall) => {
        const old = placedOn(nodes, feature, wall)
        const fit = fitFeature({
          feature,
          wall,
          room,
          nodes,
          slots,
          replacing: old && { id: old.id },
        })
        return { wall, old, fit, pence: fit.ok ? prices.feature(fit.node) : null }
      }),
    [nodes, room, feature, slots, prices],
  )
  const groups = useMemo(() => {
    const labels = new Map(
      (feature.recipe as { slots: { id: string; label: string }[] }).slots.map((slot) => [
        slot.id,
        slot.label,
      ]),
    )
    return [...new Set(feature.allowedFinishes.map((one) => one.slotId))].flatMap((slotId) => {
      const ids = feature.allowedFinishes
        .filter((one) => one.slotId === slotId)
        .flatMap((one) => one.finishAssetIds)
      const finishes = materials.filter((material) => ids.includes(material.id))
      return finishes.length ? [{ slotId, label: labels.get(slotId) ?? 'Finish', finishes }] : []
    })
  }, [feature, materials])
  const fitting = walls.filter((one) => one.fit.ok)
  const not = walls.filter((one) => !one.fit.ok)
  const notes = [
    feature.fitting.siteMeasureNeeded && 'Measured at your home before it is made.',
    feature.fitting.electricianNeeded && 'Needs an electrician.',
  ].filter(Boolean)
  const choose = (slotId: string, id: string | null) =>
    setSlots(({ [slotId]: _old, ...rest }) =>
      id ? { ...rest, [slotId]: toLibraryMaterialRef(id) } : rest,
    )
  return (
    <div className="mt-2 max-h-56 space-y-3 overflow-y-auto pr-1">
      {feature.description && <p className="text-stone-600 text-xs">{feature.description}</p>}
      {groups.map(({ slotId, label, finishes }) => (
        <div key={slotId}>
          <div className="mb-1 text-[11px] text-stone-500">{label}</div>
          <div className="flex flex-wrap gap-1.5">
            {[null, ...finishes].map((finish) => {
              const ref = finish ? toLibraryMaterialRef(finish.id) : undefined
              return (
                <button
                  aria-pressed={slots[slotId] === ref}
                  className={`flex items-center gap-1.5 rounded-full border px-2 py-1 text-[11px] ${slots[slotId] === ref ? 'border-stone-900 bg-white' : 'border-stone-300'}`}
                  key={finish?.id ?? 'standard'}
                  onClick={() => choose(slotId, finish?.id ?? null)}
                  type="button"
                >
                  {finish && (
                    <span
                      className="h-3.5 w-3.5 rounded-full border border-stone-300 bg-cover"
                      style={{
                        backgroundColor: finish.previewColor,
                        backgroundImage: finish.previewThumbnailUrl
                          ? `url(${JSON.stringify(finish.previewThumbnailUrl)})`
                          : undefined,
                      }}
                    />
                  )}
                  {finish?.label ?? 'Standard'}
                </button>
              )
            })}
          </div>
        </div>
      ))}
      <ul className="space-y-1.5">
        {fitting.map(({ wall, old, fit, pence }) => (
          <li key={wall.id}>
            <button
              className="flex w-full items-center justify-between gap-3 rounded-lg bg-stone-900 px-3 py-2 text-left text-stone-50 text-xs hover:bg-stone-700"
              onClick={() => {
                const reason = putFeature(feature, wall, room, slots)
                setRefused(reason)
                if (!reason) {
                  onPlaced()
                  lookAt(room, wall.index)
                }
              }}
              type="button"
            >
              <span>
                {old ? 'Change it on' : 'Put on'} {wall.name}
                {fit.ok && (
                  <span className="ml-2 text-stone-300">
                    {cm(fit.width)} × {cm(fit.height)} cm
                  </span>
                )}
              </span>
              <span>{pence === null ? 'Price on request' : formatPence(pence)}</span>
            </button>
          </li>
        ))}
        {not.map(({ wall, fit }) => (
          <li className="px-1 text-[11px] text-stone-500" key={wall.id}>
            {wall.name}: {fit.ok ? '' : fit.reason}
          </li>
        ))}
      </ul>
      {refused && <p className="text-rose-700 text-xs">{refused}</p>}
      {notes.length > 0 && <p className="text-[11px] text-stone-500">{notes.join(' ')}</p>}
    </div>
  )
}
