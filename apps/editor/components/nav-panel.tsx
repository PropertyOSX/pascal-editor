'use client'

import { type AnyNode, type AnyNodeId, runWithoutNodeWriteLock, useScene } from '@pascal-app/core'
import { useViewer } from '@pascal-app/viewer'
import { useSyncExternalStore } from 'react'
import {
  degreesToRadians,
  fitFloorItem,
  floorItemLimits,
  movingLabel,
  type NavViewAxis,
  navViewStore,
  sendNavCommand,
  spinDegrees,
} from '@/lib/customer-nav'
import { orbitView, type RoomInfo } from '@/lib/property-rooms'

function Slider({
  label,
  hint,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  label: string
  hint?: string
  value: number
  min: number
  max: number
  step: number
  display: string
  onChange: (value: number) => void
}) {
  return (
    <label className="flex flex-col gap-1 text-[11px]">
      <span className="flex items-baseline justify-between gap-2">
        <span className="font-medium">{label}</span>
        <span className="text-muted-foreground tabular-nums">{display}</span>
      </span>
      <input
        aria-label={hint ? `${label}, ${hint}` : label}
        className="h-1.5 w-full cursor-pointer accent-[#b69a65]"
        max={max}
        min={min}
        onChange={(event) => onChange(Number(event.target.value))}
        step={step}
        type="range"
        value={Math.min(max, Math.max(min, value))}
      />
    </label>
  )
}

function ViewSliders({ room }: { room: RoomInfo }) {
  const view = useSyncExternalStore(navViewStore.subscribe, navViewStore.get, () => null)
  const orbit = orbitView(room)
  // The look-at point stays inside the room, so that is as far across as the slider needs to go.
  const reach = Math.hypot(orbit.pan.x, orbit.pan.z)
  if (!view) return null
  // Slid to the right means closer, so the slider runs opposite to the distance.
  const nearestFirst = (distance: number) => orbit.maxDistance + orbit.minDistance - distance
  const move = (axis: NavViewAxis) => (value: number) => sendNavCommand({ axis, value })
  return (
    <>
      <Slider
        display={`${Math.round(view.across * 100) / 100} m`}
        label="Left / right"
        max={reach}
        min={-reach}
        onChange={move('across')}
        step={0.05}
        value={view.across}
      />
      <Slider
        display={`${Math.round(view.along * 100) / 100} m`}
        label="Forward / back"
        max={reach}
        min={-reach}
        onChange={move('along')}
        step={0.05}
        value={view.along}
      />
      <Slider
        display={`${Math.round(view.height * 100) / 100} m`}
        label="Up / down"
        max={orbit.pan.y}
        min={0}
        onChange={move('height')}
        step={0.05}
        value={view.height}
      />
      <Slider
        display={`${Math.round((view.azimuth * 180) / Math.PI)}°`}
        label="Rotate"
        max={Math.PI}
        min={-Math.PI}
        onChange={move('azimuth')}
        step={0.02}
        value={view.azimuth}
      />
      <Slider
        display={`${Math.round((view.tilt * 180) / Math.PI)}°`}
        label="Tilt"
        max={view.maxTilt}
        min={0.2}
        onChange={move('tilt')}
        step={0.02}
        value={view.tilt}
      />
      <Slider
        display={`${Math.round(view.distance * 10) / 10} m away`}
        label="Zoom"
        max={orbit.maxDistance}
        min={orbit.minDistance}
        onChange={(value) => sendNavCommand({ axis: 'distance', value: nearestFirst(value) })}
        step={0.05}
        value={nearestFirst(view.distance)}
      />
    </>
  )
}

type ItemLike = AnyNode & {
  position: [number, number, number]
  rotation: [number, number, number]
  asset: { dimensions: [number, number, number] }
}

function ItemSliders({ item, room }: { item: ItemLike; room: RoomInfo }) {
  const footprint = { width: item.asset.dimensions[0], depth: item.asset.dimensions[2] }
  const spin = item.rotation[1]
  const limits = floorItemLimits(room, footprint, spin)
  const write = (data: Partial<ItemLike>) =>
    runWithoutNodeWriteLock(() =>
      useScene.getState().updateNode(item.id as AnyNodeId, data as unknown as Partial<AnyNode>),
    )
  const moveTo = (x: number, z: number, nextSpin: number) => {
    const fitted = fitFloorItem(room, footprint, { x, z, spin: nextSpin })
    write({
      position: [fitted.x, item.position[1], fitted.z],
      rotation: [item.rotation[0], fitted.spin, item.rotation[2]],
    })
  }
  const metres = (value: number) => `${Math.round(value * 100) / 100} m`
  return (
    <>
      <Slider
        display={metres(item.position[0])}
        label="Left / right"
        max={limits.x.max}
        min={limits.x.min}
        onChange={(x) => moveTo(x, item.position[2], spin)}
        step={0.01}
        value={item.position[0]}
      />
      <Slider
        display={metres(item.position[2])}
        label="Forward / back"
        max={limits.z.max}
        min={limits.z.min}
        onChange={(z) => moveTo(item.position[0], z, spin)}
        step={0.01}
        value={item.position[2]}
      />
      <Slider
        display={`${spinDegrees(spin)}°`}
        label="Spin"
        max={359}
        min={0}
        onChange={(degrees) =>
          moveTo(item.position[0], item.position[2], degreesToRadians(degrees))
        }
        step={1}
        value={spinDegrees(spin)}
      />
    </>
  )
}

/** Right-hand sliders: the only way the view, or a selected item, moves. */
export function NavPanel({ room }: { room: RoomInfo }) {
  const selectedId = useViewer((state) => state.selection.selectedIds[0])
  const selected = useScene((state) =>
    selectedId ? (state.nodes[selectedId as AnyNodeId] as AnyNode | undefined) : undefined,
  )
  const label = movingLabel(selected as { type: string; name?: string | null } | undefined)
  return (
    <>
      <div
        aria-live="polite"
        className={`dark pointer-events-none absolute top-3 left-1/2 z-30 -translate-x-1/2 rounded-full px-3 py-1 font-medium text-xs shadow-lg backdrop-blur-md ${
          label.kind === 'item' ? 'bg-[#b69a65]/90 text-[#20211f]' : 'bg-zinc-950/60 text-zinc-100'
        }`}
      >
        {label.text}
      </div>
      <div
        aria-label="Navigation"
        className="dark pointer-events-auto absolute top-14 right-3 z-30 flex w-48 flex-col gap-3 rounded-xl bg-zinc-950/60 p-3 text-zinc-100 shadow-xl backdrop-blur-md"
        role="group"
      >
        <h3 className="font-semibold text-xs">
          {label.kind === 'item' ? 'Move item' : 'Move view'}
        </h3>
        {label.kind === 'item' ? (
          <ItemSliders item={selected as unknown as ItemLike} room={room} />
        ) : (
          <ViewSliders room={room} />
        )}
        {label.kind === 'item' && (
          <p className="text-[10px] text-zinc-400">Click an empty spot to move the view again.</p>
        )}
      </div>
    </>
  )
}
