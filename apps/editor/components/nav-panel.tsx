'use client'

import {
  type AnyNode,
  type AnyNodeId,
  getCatalogMaterialById,
  isApplyingRemoteSceneChange,
  runWithoutNodeWriteLock,
  surfaceCoordinates,
  useScene,
} from '@pascal-app/core'
import {
  setPaintSurfaceGuard,
  useEditor,
  useInteractionScope,
  usePaintRegionMode,
} from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import {
  alongWall,
  DEFAULT_STEP,
  degreesToRadians,
  fitFloorItem,
  inchesToMetres,
  movingLabel,
  type NavViewAxis,
  navViewStore,
  placeWallItem,
  STEP_SIZES,
  type StepSize,
  screenMove,
  sendNavCommand,
  spinDegrees,
} from '@/lib/customer-nav'
import { assetOn, finishRefusal, placeChoices } from '@/lib/places'
import type { RoomInfo } from '@/lib/property-rooms'
import { topOver } from '@/lib/room-parts'
import { STUDIO_PAINTS } from '@/lib/studio-paints'
import { usePublishedCatalogue } from '@/lib/use-published-catalogue'
import { ItemColours } from './item-colours'

const HOLD_DELAY_MS = 380
const HOLD_REPEAT_MS = 90
const TUCK_AFTER_OPENING_MS = 5000
const TUCK_AFTER_USE_MS = 3000

/** One click is one step; holding the button repeats it. */
function StepButton({
  label,
  onStep,
  children,
}: {
  label: string
  onStep: () => void
  children: ReactNode
}) {
  const timers = useRef<{
    start?: ReturnType<typeof setTimeout>
    repeat?: ReturnType<typeof setInterval>
  }>({})
  const act = useRef(onStep)
  act.current = onStep
  const stop = () => {
    clearTimeout(timers.current.start)
    clearInterval(timers.current.repeat)
  }
  useEffect(() => stop, [])
  return (
    <button
      aria-label={label}
      className="flex h-8 w-9 items-center justify-center rounded-lg bg-white/10 text-zinc-100 hover:bg-white/20 active:bg-[#b69a65] active:text-[#20211f]"
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') act.current()
      }}
      onPointerCancel={stop}
      onPointerDown={() => {
        act.current()
        timers.current.start = setTimeout(() => {
          timers.current.repeat = setInterval(() => act.current(), HOLD_REPEAT_MS)
        }, HOLD_DELAY_MS)
      }}
      onPointerLeave={stop}
      onPointerUp={stop}
      title={label}
      type="button"
    >
      {children}
    </button>
  )
}

function Row({
  label,
  readout,
  first,
  second,
}: {
  label: string
  readout?: string
  first: { label: string; icon: ReactNode; onStep: () => void }
  second: { label: string; icon: ReactNode; onStep: () => void }
}) {
  return (
    <div className="flex flex-col items-center gap-1 text-[11px]">
      <span className="text-center">
        <span className="block font-medium">{label}</span>
        <span className="block h-3 text-[10px] text-zinc-400 tabular-nums">{readout}</span>
      </span>
      <div className="flex gap-1">
        <StepButton label={first.label} onStep={first.onStep}>
          {first.icon}
        </StepButton>
        <StepButton label={second.label} onStep={second.onStep}>
          {second.icon}
        </StepButton>
      </div>
    </div>
  )
}

const ICON = 'h-4 w-4'

function StepChooser({ value, onChange }: { value: StepSize; onChange: (size: StepSize) => void }) {
  return (
    <div className="flex w-40 flex-col gap-1">
      <span className="text-[10px] text-zinc-400">Each click moves</span>
      <div className="grid grid-cols-4 gap-1" role="radiogroup" aria-label="Step size">
        {STEP_SIZES.map((size) => (
          <button
            aria-checked={value === size}
            className={`rounded-md py-1 font-medium text-[11px] ${
              value === size
                ? 'bg-[#b69a65] text-[#20211f]'
                : 'bg-white/10 text-zinc-100 hover:bg-white/20'
            }`}
            key={size}
            onClick={() => onChange(size)}
            role="radio"
            type="button"
          >
            {size}"
          </button>
        ))}
      </div>
      <span className="text-[10px] text-zinc-500">Turning uses degrees: {value}°</span>
    </div>
  )
}

function ViewControls({ step }: { step: StepSize }) {
  const view = useSyncExternalStore(navViewStore.subscribe, navViewStore.get, () => null)
  // Limits are lifted for now, matching the camera.
  const reach = 500
  const top = 500
  const nearest = 0.05
  const farthest = 500
  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
  if (!view) return null
  // A step on the view is scaled to how far away the camera is (5 m away is the reference), so a click
  // shifts the picture by a visible amount in a big scene and a small one.
  const metres = inchesToMetres(step) * Math.max(0.25, view.distance / 5)
  const radians = degreesToRadians(step)
  // Read the camera as it is at the click, not as it was at the last render.
  const nudge = (axis: NavViewAxis, by: number, min?: number, max?: number) => () => {
    const now = navViewStore.get()
    if (!now) return
    const next = now[axis] + by
    sendNavCommand({
      axis,
      value: min === undefined || max === undefined ? next : clamp(next, min, max),
    })
  }
  return (
    <>
      <Row
        label="Left / right"
        first={{
          label: 'Move view left',
          icon: <ArrowLeft className={ICON} />,
          onStep: nudge('across', -metres, -reach, reach),
        }}
        second={{
          label: 'Move view right',
          icon: <ArrowRight className={ICON} />,
          onStep: nudge('across', metres, -reach, reach),
        }}
      />
      <Row
        label="Forward / back"
        first={{
          label: 'Move view forward',
          icon: <ArrowUp className={ICON} />,
          onStep: nudge('along', metres, -reach, reach),
        }}
        second={{
          label: 'Move view back',
          icon: <ArrowDown className={ICON} />,
          onStep: nudge('along', -metres, -reach, reach),
        }}
      />
      <Row
        label="Up / down"
        first={{
          label: 'Move view up',
          icon: <ChevronUp className={ICON} />,
          onStep: nudge('height', metres, -top, top),
        }}
        second={{
          label: 'Move view down',
          icon: <ChevronDown className={ICON} />,
          onStep: nudge('height', -metres, -top, top),
        }}
      />
      <Row
        label="Rotate"
        first={{
          label: 'Rotate view left',
          icon: <RotateCcw className={ICON} />,
          onStep: nudge('azimuth', -radians),
        }}
        second={{
          label: 'Rotate view right',
          icon: <RotateCw className={ICON} />,
          onStep: nudge('azimuth', radians),
        }}
        readout={`${Math.round((view.azimuth * 180) / Math.PI)}°`}
      />
      <Row
        label="Tilt"
        first={{
          label: 'Tilt view up',
          icon: <ChevronUp className={ICON} />,
          onStep: nudge('tilt', -radians, 0, view.maxTilt),
        }}
        second={{
          label: 'Tilt view down',
          icon: <ChevronDown className={ICON} />,
          onStep: nudge('tilt', radians, 0, view.maxTilt),
        }}
        readout={`${Math.round((view.tilt * 180) / Math.PI)}° from above`}
      />
      <Row
        label="Zoom"
        first={{
          label: 'Zoom out',
          icon: <ZoomOut className={ICON} />,
          onStep: nudge('distance', metres, nearest, farthest),
        }}
        second={{
          label: 'Zoom in',
          icon: <ZoomIn className={ICON} />,
          onStep: nudge('distance', -metres, nearest, farthest),
        }}
      />
    </>
  )
}

type ItemLike = AnyNode & {
  position: [number, number, number]
  rotation: [number, number, number]
  // Items placed on the floor slab carry their real position here; the document rewrites
  // `position` and `rotation` from it, so a move has to change it too.
  surfaceBinding?: { target: string; feature: string; u: number; v: number }
  surfaceRotation?: number
  side?: 'front' | 'back'
  asset: { dimensions: [number, number, number]; attachTo?: string }
}

type WallLike = AnyNode & {
  start: [number, number]
  end: [number, number]
  height?: number
  topProfile?: [number, number][]
}

/** What a piece hung by hand is fixed to holds its real place, so a move has to change that as well. */
function boundTo(item: ItemLike, position: [number, number, number]) {
  const binding = item.surfaceBinding
  const nodes = useScene.getState().nodes
  const host = binding && nodes[binding.target as AnyNodeId]
  if (!host) return {}
  const { u, v } = surfaceCoordinates(
    host,
    binding.feature,
    position,
    (id) => nodes[id as AnyNodeId],
  )
  return { surfaceBinding: { ...binding, u, v } }
}

/** Buttons for a picture, shelf or light: along and up a wall, or across a ceiling. */
function HungItemControls({
  item,
  room,
  step,
}: {
  item: ItemLike
  room: RoomInfo
  step: StepSize
}) {
  const [problem, setProblem] = useState<string | null>(null)
  const onCeiling = item.asset.attachTo === 'ceiling'
  const metres = inchesToMetres(step)
  const size = { width: item.asset.dimensions[0], height: item.asset.dimensions[1] }
  const apply = (data: Record<string, unknown>) => {
    if (useScene.getState().readOnly)
      return setProblem('This room is read-only, so it cannot be changed.')
    runWithoutNodeWriteLock(() =>
      useScene.getState().updateNode(item.id as AnyNodeId, data as unknown as Partial<AnyNode>),
    )
    setProblem(null)
  }
  const nudge =
    (right: number, other: number, turn = 0) =>
    () => {
      try {
        const live = useScene.getState().nodes[item.id as AnyNodeId] as unknown as
          | ItemLike
          | undefined
        if (!live) return setProblem('This item is no longer in the room.')
        const azimuth = navViewStore.get()?.azimuth ?? 0
        if (onCeiling) {
          const { dx, dz } = screenMove(azimuth, right, other, metres)
          const fitted = fitFloorItem(
            room,
            { width: size.width, depth: item.asset.dimensions[2], height: room.height },
            { x: live.position[0] + dx, z: live.position[2] + dz, spin: live.rotation[1] },
          )
          const position: [number, number, number] = [fitted.x, live.position[1], fitted.z]
          return apply({ position, ...boundTo(live, position) })
        }
        const wall = useScene.getState().nodes[live.parentId as AnyNodeId] as unknown as
          | WallLike
          | undefined
        if (!wall || wall.type !== 'wall') return setProblem('This item is not on a wall.')
        const run = { x: wall.end[0] - wall.start[0], z: wall.end[1] - wall.start[1] }
        const length = Math.hypot(run.x, run.z)
        const moved = placeWallItem(
          {
            length,
            height: wall.height ?? room.height,
            topOver: (from, to) => topOver(wall, from, to),
          },
          size,
          {
            x: live.position[0],
            y: live.position[1],
            roll: live.rotation[2],
            side: live.side === 'back' ? 'back' : 'front',
          },
          {
            along: right
              ? alongWall(azimuth, { x: run.x / length, z: run.z / length }, right > 0 ? 1 : -1) *
                metres
              : 0,
            up: other * metres,
            turn,
          },
        )
        const position: [number, number, number] = [moved.x, moved.y, live.position[2]]
        apply({
          position,
          ...boundTo(live, position),
          rotation: [live.rotation[0], live.rotation[1], moved.roll],
          wallT: moved.t,
        })
      } catch (error) {
        setProblem(`The move failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
  const spin = (turn: number) => () => {
    try {
      const live = useScene.getState().nodes[item.id as AnyNodeId] as unknown as
        | ItemLike
        | undefined
      if (!live) return setProblem('This item is no longer in the room.')
      const fitted = fitFloorItem(
        room,
        { width: size.width, depth: item.asset.dimensions[2], height: room.height },
        {
          x: live.position[0],
          z: live.position[2],
          spin: live.rotation[1] + turn * degreesToRadians(step),
        },
      )
      const position: [number, number, number] = [fitted.x, live.position[1], fitted.z]
      apply({
        position,
        rotation: [live.rotation[0], fitted.spin, live.rotation[2]],
        ...boundTo(live, position),
        // Seen from under the ceiling, which faces down, the turn runs the other way.
        ...(live.surfaceBinding && {
          surfaceRotation:
            (live.surfaceRotation ?? 0) - (fitted.spin - live.rotation[1]),
        }),
      })
    } catch (error) {
      setProblem(`The turn failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return (
    <>
      <Row
        label="Left / right"
        first={{
          label: 'Move item left',
          icon: <ArrowLeft className={ICON} />,
          onStep: nudge(-1, 0),
        }}
        second={{
          label: 'Move item right',
          icon: <ArrowRight className={ICON} />,
          onStep: nudge(1, 0),
        }}
      />
      <Row
        label={onCeiling ? 'Forward / back' : 'Up / down'}
        first={{
          label: onCeiling ? 'Move item forward' : 'Move item up',
          icon: <ArrowUp className={ICON} />,
          onStep: nudge(0, 1),
        }}
        second={{
          label: onCeiling ? 'Move item back' : 'Move item down',
          icon: <ArrowDown className={ICON} />,
          onStep: nudge(0, -1),
        }}
      />
      {onCeiling && (
        <Row
          label="Spin"
          first={{
            label: 'Spin item left',
            icon: <RotateCcw className={ICON} />,
            onStep: spin(-1),
          }}
          second={{
            label: 'Spin item right',
            icon: <RotateCw className={ICON} />,
            onStep: spin(1),
          }}
          readout={`${spinDegrees(item.rotation[1])}°`}
        />
      )}
      {problem && <p className="max-w-sm text-[10px] text-red-300">{problem}</p>}
    </>
  )
}

function ItemControls({
  itemId,
  room,
  step,
}: {
  itemId: AnyNodeId
  room: RoomInfo
  step: StepSize
}) {
  const item = useScene((state) => state.nodes[itemId] as unknown as ItemLike | undefined)
  const [problem, setProblem] = useState<string | null>(null)
  const latest = useRef(0)
  if (!item) return null
  if (item.asset.attachTo) return <HungItemControls item={item} room={room} step={step} />
  const [width, height, depth] = item.asset.dimensions
  const footprint = { width, height, depth }
  const metres = inchesToMetres(step)
  const radians = degreesToRadians(step)
  // Moves are as the viewer sees them, and read the item as it is at the click.
  const move = (right: number, forward: number, turn: number) => () => {
    try {
      const live = useScene.getState().nodes[itemId] as unknown as ItemLike | undefined
      if (!live) return setProblem('This item is no longer in the room.')
      if (useScene.getState().readOnly)
        return setProblem('This room is read-only, so it cannot be changed.')
      const { dx, dz } = screenMove(navViewStore.get()?.azimuth ?? 0, right, forward, metres)
      const fitted = fitFloorItem(room, footprint, {
        x: live.position[0] + dx,
        z: live.position[2] + dz,
        spin: live.rotation[1] + turn * radians,
      })
      const position: [number, number, number] = [fitted.x, live.position[1], fitted.z]
      const rotation: [number, number, number] = [live.rotation[0], fitted.spin, live.rotation[2]]
      const mine = ++latest.current
      // Who rewrites the item afterwards: read the cause off the first write that differs from ours.
      let culprit = ''
      const watch = useScene.subscribe((state) => {
        const seen = state.nodes[itemId] as unknown as ItemLike | undefined
        if (culprit || !seen) return
        if (seen.position.join() === position.join() && seen.rotation.join() === rotation.join())
          return
        const scope = useInteractionScope.getState().scope as { kind?: string } | null
        const frames = (new Error().stack ?? '')
          .split('\n')
          .slice(2, 7)
          .map((line) => line.trim().replace(/\(?https?:\/\/[^/]+\/_next\/static\//, '('))
          .join(' | ')
        culprit = `[remote=${isApplyingRemoteSceneChange()} scope=${scope?.kind ?? 'none'}] ${frames}`
      })
      runWithoutNodeWriteLock(() =>
        useScene.getState().updateNode(itemId, {
          position,
          rotation,
          ...(live.surfaceBinding && {
            surfaceBinding: { ...live.surfaceBinding, u: fitted.x, v: fitted.z },
            surfaceRotation: fitted.spin,
          }),
        } as unknown as Partial<AnyNode>),
      )
      const now = useScene.getState().nodes[itemId] as unknown as ItemLike | undefined
      if (!now || now === live) {
        watch()
        return setProblem('The studio did not accept this move.')
      }
      setProblem(null)
      setTimeout(() => {
        watch()
        const later = useScene.getState().nodes[itemId] as unknown as ItemLike | undefined
        if (
          mine === latest.current &&
          later &&
          (later.position.join() !== position.join() || later.rotation.join() !== rotation.join())
        )
          setProblem(`The studio moved the item back. ${culprit.slice(0, 420)}`)
      }, 400)
    } catch (error) {
      setProblem(`The move failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return (
    <>
      <Row
        label="Left / right"
        first={{
          label: 'Move item left',
          icon: <ArrowLeft className={ICON} />,
          onStep: move(-1, 0, 0),
        }}
        second={{
          label: 'Move item right',
          icon: <ArrowRight className={ICON} />,
          onStep: move(1, 0, 0),
        }}
      />
      <Row
        label="Forward / back"
        first={{
          label: 'Move item forward',
          icon: <ArrowUp className={ICON} />,
          onStep: move(0, 1, 0),
        }}
        second={{
          label: 'Move item back',
          icon: <ArrowDown className={ICON} />,
          onStep: move(0, -1, 0),
        }}
      />
      <Row
        label="Spin"
        first={{
          label: 'Spin item left',
          icon: <RotateCcw className={ICON} />,
          onStep: move(0, 0, -1),
        }}
        second={{
          label: 'Spin item right',
          icon: <RotateCw className={ICON} />,
          onStep: move(0, 0, 1),
        }}
        readout={`${spinDegrees(item.rotation[1])}°`}
      />
      {problem && <p className="max-w-sm break-all text-[10px] text-red-300">{problem}</p>}
    </>
  )
}

/**
 * The panel tucks itself away, leaving a label. Pointing at, tapping or tabbing to the label brings it
 * back, and so does picking an item; it stays while it is pointed at or used from the keyboard.
 */
function SelfHiding({ picked, children }: { picked: string | undefined; children: ReactNode }) {
  const [open, setOpen] = useState(true)
  const panel = useRef<HTMLDivElement>(null)
  const label = useRef<HTMLButtonElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const openedAt = useRef(0)
  const byKeyboard = useRef(false)
  const tuck = useCallback(() => {
    clearTimeout(timer.current)
    const hadFocus = panel.current?.contains(document.activeElement)
    setOpen(false)
    if (hadFocus) requestAnimationFrame(() => label.current?.focus({ preventScroll: true }))
  }, [])
  const tuckLater = useCallback(
    (wait = TUCK_AFTER_USE_MS) => {
      clearTimeout(timer.current)
      timer.current = setTimeout(() => {
        const inUse =
          panel.current?.matches(':hover') ||
          label.current?.matches(':hover') ||
          (byKeyboard.current && panel.current?.contains(document.activeElement))
        if (inUse) tuckLater()
        else tuck()
      }, wait)
    },
    [tuck],
  )
  const show = () => {
    if (!open) openedAt.current = performance.now()
    setOpen(true)
    tuckLater()
  }
  // The label stays underneath, unseen, so that a mouse resting on the very edge keeps the panel open.
  // The panel opens under the pointer, so a press meant for the label must not also move the view.
  const guard = (event: { stopPropagation: () => void }) => {
    if (performance.now() - openedAt.current < 400) event.stopPropagation()
    tuckLater()
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: picking another item must open it again
  useEffect(() => {
    setOpen(true)
    tuckLater(TUCK_AFTER_OPENING_MS)
    return () => clearTimeout(timer.current)
  }, [picked, tuckLater])
  useEffect(() => {
    const onPress = (event: PointerEvent) => {
      if (event.target instanceof HTMLCanvasElement) tuck()
    }
    window.addEventListener('pointerdown', onPress, true)
    return () => window.removeEventListener('pointerdown', onPress, true)
  }, [tuck])
  // Taking hold of a piece picks it, which opens this; it must not cover the floor the piece is going over.
  const dragging = useViewer((state) => state.inputDragging)
  useEffect(() => {
    if (dragging) tuck()
  }, [dragging, tuck])
  return (
    <>
      <button
        aria-expanded={open}
        className={`dark pointer-events-auto absolute right-3 bottom-6 z-30 min-h-10 rounded-xl md:right-auto md:bottom-0 md:left-1/2 md:-translate-x-1/2 md:rounded-b-none bg-zinc-950/70 px-5 font-medium text-xs text-zinc-100 shadow-xl backdrop-blur-md ${
          open ? 'opacity-0' : ''
        }`}
        onClick={(event) => {
          show()
          byKeyboard.current = event.detail === 0
          if (byKeyboard.current)
            requestAnimationFrame(() => panel.current?.querySelector('button')?.focus())
        }}
        onPointerEnter={(event) => event.pointerType === 'mouse' && show()}
        ref={label}
        tabIndex={open ? -1 : 0}
        type="button"
      >
        Navigation
      </button>
      <div
        aria-label="Navigation"
        className={`dark absolute inset-x-2 bottom-14 z-30 flex flex-row md:inset-x-auto md:bottom-4 md:left-1/2 md:max-w-[calc(100%-2rem)] md:-translate-x-1/2 flex-wrap items-end justify-center gap-x-5 gap-y-2 rounded-xl bg-zinc-950/60 px-4 py-3 text-zinc-100 shadow-xl backdrop-blur-md transition-[translate,opacity] duration-200 motion-reduce:transition-none ${
          open ? 'pointer-events-auto' : 'pointer-events-none translate-y-8 opacity-0'
        }`}
        inert={!open}
        onClickCapture={guard}
        onKeyDown={() => {
          byKeyboard.current = true
        }}
        onPointerDownCapture={(event) => {
          byKeyboard.current = false
          guard(event)
        }}
        ref={panel}
        role="group"
      >
        {children}
      </div>
    </>
  )
}

/** Our own paints and finishes go only where Cocoon says; the rest of the library is as it was. */
function useFinishesKeptToTheirPlace() {
  const { materials } = usePublishedCatalogue()
  useEffect(() => {
    const ours = new Map([...STUDIO_PAINTS, ...materials].map((one) => [one.id, one]))
    setPaintSurfaceGuard((node, role, preset) => {
      const finish = ours.get(preset?.replace(/^library:/, '') ?? '')
      if (node.type === 'wall')
        return /skirting|crown|chairrail/i.test(role ?? '') ? null : finishRefusal(finish, 'wall')
      if (node.type === 'slab' || node.type === 'zone') return finishRefusal(finish, 'floor')
      return node.type === 'ceiling' ? finishRefusal(finish, 'ceiling') : null
    })
    return () => setPaintSurfaceGuard(null)
  }, [materials])
}

/** For a product that goes in more than one place: which of them it is being put in now. */
function PlaceChooser() {
  const { assets } = usePublishedCatalogue()
  const item = useEditor((state) => state.selectedItem)
  const made = assets.find((one) => one.id === item?.id)
  if (!item || !made) return null
  const choices = placeChoices(made)
  if (!choices.length) return null
  // `made` still has every place; which one is in hand now shows on the item itself.
  const now = placeChoices({ ...item, places: (made as { places?: unknown }).places } as never)
  return (
    <span className="flex gap-1" role="group" aria-label="Where it goes">
      {choices.map(({ place, label }) => {
        const on = !!now.find((one) => one.place === place)?.on
        return (
          <button
            aria-pressed={on}
            className={`rounded-full px-2.5 py-0.5 ${on ? 'bg-white text-[#20211f]' : 'bg-[#20211f]/15 hover:bg-[#20211f]/30'}`}
            key={place}
            onClick={() => useEditor.getState().setSelectedItem(assetOn(made, place))}
            type="button"
          >
            {label}
          </button>
        )
      })}
    </span>
  )
}

/** Right-hand buttons: the only way the view, or a selected item, moves. */
export function NavPanel({ room }: { room: RoomInfo }) {
  const [step, setStep] = useState<StepSize>(DEFAULT_STEP)
  const selectedId = useViewer((state) => state.selection.selectedIds[0])
  const selected = useScene((state) =>
    selectedId ? (state.nodes[selectedId as AnyNodeId] as AnyNode | undefined) : undefined,
  )
  useFinishesKeptToTheirPlace()
  const placing = useEditor((state) => state.mode === 'build' && state.tool === 'item')
  const painting = useEditor((state) => state.mode === 'material-paint')
  const refused = usePaintRegionMode((state) => state.notice)
  /** What is in hand, and stays in hand when the menu folds away; null when nothing is. */
  const inHand = useEditor((state) => {
    if (state.mode === 'build' && state.tool) return `Placing: ${state.tool.replaceAll('-', ' ')}`
    if (state.mode !== 'material-paint') return null
    const id = state.activePaintMaterial?.materialPreset?.replace(/^library:/, '')
    const colour = getCatalogMaterialById(id)?.label
    return colour ? `Painting: ${colour}` : 'Painting'
  })
  // Opening another tab is as good as pressing Done.
  useEffect(
    () =>
      useEditor.subscribe((state, before) => {
        if (
          state.activeSidebarPanel !== before.activeSidebarPanel &&
          state.activeSidebarPanel !== 'paint' &&
          state.mode === 'material-paint'
        )
          state.setMode('select')
      }),
    [],
  )
  const label = movingLabel(selected as { type: string; name?: string | null } | undefined)
  return (
    <>
      {inHand ? (
        <div
          aria-live="polite"
          className="dark pointer-events-auto absolute top-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full bg-[#b69a65]/90 py-1 pr-1 pl-3 font-medium text-[#20211f] text-xs shadow-lg backdrop-blur-md"
        >
          {inHand}
          {placing && <PlaceChooser />}
          <button
            className="rounded-full bg-[#20211f] px-2.5 py-0.5 text-[#f5f1e8] hover:bg-black"
            onClick={() => useEditor.getState().setMode('select')}
            type="button"
          >
            Done
          </button>
          {painting && refused && (
            <p className="absolute top-full left-1/2 mt-36 w-max max-w-[80vw] -translate-x-1/2 whitespace-normal rounded-lg bg-zinc-950/85 md:mt-2 px-3 py-1.5 text-center text-zinc-100">
              {refused}
            </p>
          )}
        </div>
      ) : (
        <div
          aria-live="polite"
          className={`dark pointer-events-none absolute top-3 left-1/2 z-30 -translate-x-1/2 rounded-full px-3 py-1 font-medium text-xs shadow-lg backdrop-blur-md ${
            label.kind === 'item'
              ? 'bg-[#b69a65]/90 text-[#20211f]'
              : 'bg-zinc-950/60 text-zinc-100'
          }`}
        >
          {label.text}
        </div>
      )}
      {!inHand && selectedId && selected?.type === 'item' && (
        <ItemColours itemId={selectedId} key={selectedId} />
      )}
      <SelfHiding picked={selectedId}>
        <h3 className="font-semibold text-xs">
          {label.kind === 'item' ? 'Move item' : 'Move view'}
        </h3>
        <StepChooser onChange={setStep} value={step} />
        {label.kind === 'item' && selectedId ? (
          <ItemControls itemId={selectedId as AnyNodeId} room={room} step={step} />
        ) : (
          <ViewControls step={step} />
        )}
        {label.kind === 'item' && (
          <p className="text-[10px] text-zinc-400">Click an empty spot to move the view again.</p>
        )}
      </SelfHiding>
    </>
  )
}
