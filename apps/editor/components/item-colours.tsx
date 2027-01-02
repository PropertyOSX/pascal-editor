'use client'

import {
  type AnyNode,
  type AnyNodeId,
  type ItemNode,
  runAsSingleSceneHistoryStep,
  runWithoutNodeWriteLock,
  sceneRegistry,
  toLibraryMaterialRef,
  useScene,
} from '@pascal-app/core'
import { X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { partColours } from '@/lib/item-colours'
import { usePublishedCatalogue } from '@/lib/use-published-catalogue'

/** The parts of a placed piece that take a colour, as its loaded model names them. */
function usePaintableParts(itemId: string) {
  const [parts, setParts] = useState<string[]>([])
  useEffect(() => {
    let tries = 0
    const look = () => {
      const found = new Set<string>()
      sceneRegistry.nodes.get(itemId)?.traverse((mesh) => {
        for (const slot of [(mesh.userData as { slotId?: unknown }).slotId].flat())
          if (typeof slot === 'string') found.add(slot)
      })
      setParts([...found])
      // A piece just put in may still be loading.
      if (!found.size && tries++ < 20) timer = setTimeout(look, 500)
    }
    let timer: ReturnType<typeof setTimeout>
    look()
    return () => clearTimeout(timer)
  }, [itemId])
  return parts
}

/** Colours for the piece that is picked: its fabric, timber, doors and so on, each from our own finishes. */
export function ItemColours({ itemId }: { itemId: string }) {
  const { materials } = usePublishedCatalogue()
  const item = useScene((state) => state.nodes[itemId as AnyNodeId] as AnyNode | undefined)
  const same = useScene(
    (state) =>
      Object.values(state.nodes).filter(
        (node) =>
          node?.type === 'item' && item?.type === 'item' && node.asset.id === item.asset.id,
      ).length,
  )
  const slots = usePaintableParts(itemId)
  const parts = useMemo(
    () => partColours(slots, materials).filter((one) => one.suits.length),
    [slots, materials],
  )
  const [open, setOpen] = useState(false)
  const [chosen, setChosen] = useState<string | null>(null)
  const [everyOne, setEveryOne] = useState(true)
  if (item?.type !== 'item' || !parts.length) return null
  const part = parts.find((one) => one.slot === chosen) ?? parts[0]!
  const now = item.slots?.[part.slot]

  const choose = (ref: string | null) => {
    const { nodes, readOnly } = useScene.getState()
    if (readOnly) return
    const alike = Object.values(nodes).filter(
      (node): node is ItemNode =>
        node?.type === 'item' &&
        (node.id === itemId || (everyOne && node.asset.id === item.asset.id)),
    )
    runAsSingleSceneHistoryStep(useScene, () =>
      runWithoutNodeWriteLock(() =>
        useScene.getState().applyNodeChanges({
          update: alike.map((node) => {
            const { [part.slot]: _old, ...rest } = node.slots ?? {}
            return {
              id: node.id as AnyNodeId,
              data: { slots: ref ? { ...rest, [part.slot]: ref } : rest } as Partial<AnyNode>,
            }
          }),
        }),
      ),
    )
  }
  const swatches = (list: typeof part.suits) =>
    list.map((one) => {
      const ref = toLibraryMaterialRef(one.id)
      return (
        <button
          aria-label={one.label}
          aria-pressed={now === ref}
          className={`size-9 shrink-0 rounded-full border-2 bg-center bg-cover ${now === ref ? 'border-[#b69a65] ring-2 ring-[#b69a65]' : 'border-white/30 hover:border-white'}`}
          key={one.id}
          onClick={() => choose(ref)}
          style={{
            backgroundColor: one.previewColor,
            backgroundImage: one.previewThumbnailUrl ? `url("${one.previewThumbnailUrl}")` : undefined,
          }}
          title={one.label}
          type="button"
        />
      )
    })

  if (!open)
    return (
      <button
        className="dark pointer-events-auto absolute top-12 left-1/2 z-30 -translate-x-1/2 rounded-full bg-zinc-950/80 px-4 py-1.5 font-medium text-xs text-zinc-100 shadow-lg backdrop-blur-md hover:bg-zinc-950"
        onClick={() => setOpen(true)}
        type="button"
      >
        Change colours
      </button>
    )
  const shown = [...part.suits, ...part.others].find((one) => toLibraryMaterialRef(one.id) === now)
  return (
    <div
      aria-label="Colours"
      className="dark pointer-events-auto absolute top-12 left-1/2 z-40 w-[min(24rem,calc(100%-1rem))] -translate-x-1/2 rounded-xl bg-zinc-950/90 p-3 text-xs text-zinc-100 shadow-xl backdrop-blur-md"
      role="group"
    >
      <div className="mb-2 flex items-center gap-2">
        <div className="flex flex-1 gap-1 overflow-x-auto">
          {parts.map((one) => (
            <button
              aria-pressed={one === part}
              className={`shrink-0 rounded-full px-2.5 py-1 ${one === part ? 'bg-[#b69a65] text-[#20211f]' : 'bg-white/10 hover:bg-white/20'}`}
              key={one.slot}
              onClick={() => setChosen(one.slot)}
              type="button"
            >
              {one.label}
            </button>
          ))}
        </div>
        <button
          aria-label="Close colours"
          className="rounded p-1 hover:bg-white/10"
          onClick={() => setOpen(false)}
          type="button"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto p-1">
        {swatches(part.suits)}
        {part.others.length > 0 && (
          <details className="w-full">
            <summary className="cursor-pointer py-1 text-zinc-400">More choices</summary>
            <div className="flex flex-wrap gap-2 p-1">{swatches(part.others)}</div>
          </details>
        )}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 text-zinc-300">
        <span>{shown?.label ?? 'As it comes'}</span>
        {now && (
          <button className="underline" onClick={() => choose(null)} type="button">
            Put it back
          </button>
        )}
      </div>
      {same > 1 && (
        <label className="mt-2 flex items-center gap-2 text-zinc-300">
          <input
            checked={everyOne}
            onChange={(event) => setEveryOne(event.target.checked)}
            type="checkbox"
          />
          Change all {same} the same
        </label>
      )}
    </div>
  )
}
