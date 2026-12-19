'use client'

import { type AnyNodeId, useScene } from '@pascal-app/core'
import { useViewer } from '@pascal-app/viewer'
import { Html } from '@react-three/drei'
import { ShoppingBasket, Trash2, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { basketLines, basketTotal, formatPence, itemLabelPoint, serviceLines } from '@/lib/basket'
import { useCurtainOpen } from '@/lib/curtain-state'
import type { RoomInfo } from '@/lib/property-rooms'
import { priceInPence, SERVICE_RATES_PENCE_PER_M2 } from '@/lib/studio-prices'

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

/** A small pill in the corner; opened, it lists what is in the room, and removing a line removes the item. */
export function Basket({ room }: { room: RoomInfo }) {
  const [open, setOpen] = useState(false)
  const hidden = useCurtainOpen()
  const nodes = useNodes()
  const lines = useMemo(() => basketLines(nodes, priceInPence), [nodes])
  const services = useMemo(
    () => serviceLines(nodes, room, SERVICE_RATES_PENCE_PER_M2),
    [nodes, room],
  )
  if (hidden) return null
  const itemsTotal = basketTotal(lines)
  const servicesTotal = basketTotal(services)
  const total = itemsTotal + servicesTotal
  return (
    <div className="dark pointer-events-auto absolute bottom-3 left-3 z-30 text-xs text-zinc-100">
      {open && (
        <div
          aria-label="Basket"
          className="mb-2 w-80 max-w-[calc(100vw-1.5rem)] rounded-xl bg-zinc-950/85 p-3 shadow-lg backdrop-blur-md"
          role="dialog"
        >
          <div className="mb-2 flex items-center justify-between font-medium">
            <span>Basket</span>
            <button
              aria-label="Close basket"
              className="rounded p-1 hover:bg-white/10"
              onClick={() => setOpen(false)}
              type="button"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="mt-1 mb-1 font-medium text-zinc-300">Items</p>
          {lines.length ? (
            <ul className="max-h-[30vh] space-y-1 overflow-auto">
              {lines.map((line) => (
                <li className="flex items-center gap-2" key={line.id}>
                  <span className="min-w-0 flex-1 truncate">{line.name}</span>
                  <span className="text-zinc-300">
                    {line.pence === null ? 'Price on request' : formatPence(line.pence)}
                  </span>
                  <button
                    aria-label={`Remove ${line.name} from the room`}
                    className="rounded p-1 hover:bg-white/10"
                    onClick={() => removeFromRoom(line.id)}
                    type="button"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-zinc-300">Nothing in the room yet.</p>
          )}
          <p className="mt-2 mb-1 font-medium text-zinc-300">Services</p>
          {services.length ? (
            <ul className="space-y-1">
              {services.map((line) => (
                <li className="flex items-center gap-2" key={line.id}>
                  <span className="min-w-0 flex-1 truncate">
                    {line.name} ({Math.round(line.area * 10) / 10} m²)
                  </span>
                  <span className="text-zinc-300">{formatPence(line.pence)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-zinc-300">No paint or finishes applied yet.</p>
          )}
          <div className="mt-2 flex justify-between border-white/10 border-t pt-2 font-medium">
            <span>Total</span>
            <span>{formatPence(total)}</span>
          </div>
        </div>
      )}
      <button
        aria-expanded={open}
        className="flex items-center gap-2 rounded-full bg-zinc-950/70 px-3 py-1.5 font-medium shadow-lg backdrop-blur-md hover:bg-zinc-900/80"
        onClick={() => setOpen((value) => !value)}
        type="button"
      >
        <ShoppingBasket className="h-3.5 w-3.5" />
        {lines.length} {lines.length === 1 ? 'item' : 'items'} · {formatPence(total)}
      </button>
    </div>
  )
}

/** A price tag floating by each priced item in the room; gone while the curtain is open. */
export function ItemPriceLabels({ room }: { room: RoomInfo }) {
  const hidden = useCurtainOpen()
  const nodes = useNodes()
  const labels = useMemo(
    () =>
      Object.values(nodes).flatMap((node) => {
        const pence = node.type === 'item' && node.asset ? priceInPence(node.asset.id) : null
        const point = pence === null ? null : itemLabelPoint(nodes, node, room.height)
        return pence !== null && point ? [{ id: node.id, pence, point }] : []
      }),
    [nodes, room.height],
  )
  if (hidden) return null
  return (
    <>
      {labels.map((label) => (
        <Html center key={label.id} position={label.point} style={{ pointerEvents: 'none' }}>
          <div className="whitespace-nowrap rounded-full bg-[#f5f1e8]/95 px-2 py-0.5 font-medium text-[#20211f] text-[11px] shadow">
            {formatPence(label.pence)}
          </div>
        </Html>
      ))}
    </>
  )
}
