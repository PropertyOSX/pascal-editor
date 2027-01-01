'use client'

import { type AnyNodeId, useScene } from '@pascal-app/core'
import { useViewer } from '@pascal-app/viewer'
import { Html } from '@react-three/drei'
import { ShoppingBasket, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { basketLines, basketTotal, formatPence, itemLabelPoint, serviceLines } from '@/lib/basket'
import { useCurtainOpen } from '@/lib/curtain-state'
import type { RoomInfo } from '@/lib/property-rooms'
import { SERVICE_RATES_PENCE_PER_M2 } from '@/lib/studio-prices'
import { usePrices } from '@/lib/use-published-catalogue'
import { useGoneWalls } from './clear-walls'
import { BAR_BUTTON } from './render-viewer'

const useNodes = () =>
  useScene((state) => state.nodes) as unknown as Parameters<typeof basketLines>[0]

function removeFromRoom(id: string) {
  const scene = useScene.getState()
  if (scene.readOnly) return
  scene.deleteNode(id as AnyNodeId)
  const viewer = useViewer.getState()
  const selected = viewer.selection.selectedIds
  if (selected.includes(id as never))
    viewer.setSelection({ selectedIds: selected.filter((other) => other !== id) as never })
}

/** A button in the top strip, above the 3D room buttons; opened, it lists what is in the room, and removing a line removes the item. */
export function Basket({ room }: { room: RoomInfo }) {
  const [open, setOpen] = useState(false)
  const hidden = useCurtainOpen()
  const nodes = useNodes()
  const prices = usePrices()
  const lines = useMemo(() => basketLines(nodes, prices), [nodes, prices])
  const services = useMemo(
    () => serviceLines(nodes, room, SERVICE_RATES_PENCE_PER_M2),
    [nodes, room],
  )
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  if (hidden) return null
  const itemsTotal = basketTotal(lines)
  const servicesTotal = basketTotal(services)
  const total = itemsTotal + servicesTotal
  const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
  return (
    <>
      <button
        aria-haspopup="dialog"
        className={`${BAR_BUTTON} -my-1 mr-2 shrink-0 first-of-type:ml-auto whitespace-nowrap`}
        onClick={() => setOpen(true)}
        type="button"
      >
        <ShoppingBasket className="h-3.5 w-3.5" />
        {plural(lines.length, 'item')} · {plural(services.length, 'service')} · {formatPence(total)}
      </button>
      {open &&
        createPortal(
          <div
            className="dark pointer-events-auto fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4 text-sm text-zinc-100"
            onClick={() => setOpen(false)}
            role="presentation"
          >
            <div
              aria-label="Your basket"
              aria-modal="true"
              className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl bg-zinc-950 p-5 shadow-2xl"
              onClick={(event) => event.stopPropagation()}
              role="dialog"
            >
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-semibold text-base">Your basket</h2>
                <button
                  aria-label="Close basket"
                  className="rounded p-1.5 hover:bg-white/10"
                  onClick={() => setOpen(false)}
                  type="button"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="space-y-5 overflow-auto">
                <section>
                  <div className="mb-1 flex justify-between border-white/10 border-b pb-1 font-medium">
                    <h3>Items</h3>
                    <span>{formatPence(itemsTotal)}</span>
                  </div>
                  {lines.length ? (
                    <ul className="divide-y divide-white/5">
                      {lines.map((line) => (
                        <li className="flex items-center gap-3 py-2" key={line.id}>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate">{line.name}</span>
                            <span className="block text-xs text-zinc-400">{line.includes}</span>
                          </span>
                          <span className="text-zinc-300">
                            {line.pence === null ? 'Price on request' : formatPence(line.pence)}
                          </span>
                          <button
                            aria-label={`Remove ${line.name} from the room`}
                            className="rounded p-1.5 hover:bg-white/10"
                            onClick={() => removeFromRoom(line.id)}
                            type="button"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="py-2 text-zinc-400">Nothing in the room yet.</p>
                  )}
                </section>
                <section>
                  <div className="mb-1 flex justify-between border-white/10 border-b pb-1 font-medium">
                    <h3>Services</h3>
                    <span>{formatPence(servicesTotal)}</span>
                  </div>
                  {services.length ? (
                    <ul className="divide-y divide-white/5">
                      {services.map((line) => (
                        <li className="flex items-center gap-3 py-2" key={line.id}>
                          <span className="min-w-0 flex-1">
                            {line.name} ({Math.round(line.area * 10) / 10} m²)
                          </span>
                          <span className="text-zinc-300">{formatPence(line.pence)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="py-2 text-zinc-400">No paint or finishes applied yet.</p>
                  )}
                </section>
              </div>
              <div className="mt-4 border-white/10 border-t pt-3">
                <p className="text-xs text-zinc-400">All prices are supply and fit.</p>
                <div className="mt-1 flex justify-between font-semibold text-base">
                  <span>Total</span>
                  <span>{formatPence(total)}</span>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}

/** A price tag floating by each priced item in the room; gone while the curtain is open. */
export function ItemPriceLabels({ room }: { room: RoomInfo }) {
  const hidden = useCurtainOpen()
  const gone = useGoneWalls()
  const nodes = useNodes()
  const prices = usePrices()
  const labels = useMemo(
    () =>
      Object.values(nodes).flatMap((node) => {
        const pence = node.type === 'item' && node.asset ? prices.item(node.asset.id) : null
        const point = pence === null ? null : itemLabelPoint(nodes, node, room.height)
        return pence !== null && point
          ? [{ id: node.id, pence, point, wall: node.parentId ?? '' }]
          : []
      }),
    [nodes, room.height, prices],
  )
  if (hidden) return null
  return (
    <>
      {labels
        .filter((label) => !gone.has(label.wall))
        .map((label) => (
          <Html center key={label.id} position={label.point} style={{ pointerEvents: 'none' }}>
            <div className="whitespace-nowrap rounded-full bg-[#f5f1e8]/95 px-2 py-0.5 font-medium text-[#20211f] text-[11px] shadow">
              {formatPence(label.pence)}
            </div>
          </Html>
        ))}
    </>
  )
}
