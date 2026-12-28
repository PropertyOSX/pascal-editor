'use client'

import {
  type AnyNode,
  type AnyNodeId,
  BlockNode,
  FloorOpeningNode,
  generateId,
  runAsSingleSceneHistoryStep,
  runWithoutNodeWriteLock,
  type SceneMaterialId,
  useScene,
  WallNode,
} from '@pascal-app/core'
import { type FormEvent, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { VIEW_EVENT } from '@/components/customer-camera'
import { type RoomInfo, roomInfo } from '@/lib/property-rooms'
import { roomLevelId } from '@/lib/room-level'
import { ceilingAlong, fromSide, type LoftRoom, loftProblem, openingHole } from '@/lib/room-loft'
import {
  parseRoomDims,
  planRoomResize,
  ROOM_LIMITS,
  type RoomDims,
  type RoomSize,
} from '@/lib/room-resize'
import {
  type Corner,
  type Feature,
  insideRoom,
  MAX_FEATURES,
  MAX_ROOF_OPENINGS,
  type MainWall,
  type Point,
  type RoofOpening,
  type RoomShape,
  roomOutline,
  type SlopeWall,
  shapeProblem,
} from '@/lib/room-shape'

/** The room's size and shape as the scene holds them now, so an undo or a remote change is followed too. */
export function useLiveRoom(initial: RoomInfo | undefined): RoomInfo | undefined {
  const stored = useScene((state) => {
    const site = state.nodes[state.rootNodeIds[0] as AnyNodeId]
    const room = (site?.metadata as { propertyRoom?: unknown } | undefined)?.propertyRoom
    return room ? JSON.stringify(room) : null
  })
  return useMemo(() => {
    if (!initial || !stored) return initial
    const room = roomInfo.safeParse(JSON.parse(stored))
    return room.success ? { ...room.data, number: initial.number } : initial
  }, [stored, initial])
}

const PARSERS = { wall: WallNode, block: BlockNode, 'floor-opening': FloorOpeningNode }

function movePicture(finish: string, by: number) {
  const id = finish.replace(/^scene:/, '') as SceneMaterialId
  const { materials, updateSceneMaterial } = useScene.getState()
  const material = materials[id]?.material
  const texture = material?.texture
  if (!texture?.repeat || !texture.offset) return
  const offset: [number, number] = [texture.offset[0] - by * texture.repeat[0], texture.offset[1]]
  updateSceneMaterial(id, { material: { ...material, texture: { ...texture, offset } } })
}

function applyResize(current: RoomDims, next: RoomDims) {
  const { nodes, rootNodeIds } = useScene.getState()
  const siteId = rootNodeIds[0]
  const levelId = roomLevelId(nodes as never)
  if (!siteId || !levelId) throw new Error('The room is not loaded yet.')
  const { update, create, remove, slide } = planRoomResize({
    nodes: nodes as never,
    siteId,
    levelId,
    current,
    next,
    newId: generateId,
  })
  runAsSingleSceneHistoryStep(useScene, () => {
    // All in one: with old and new walls standing together Pascal would see two rooms.
    runWithoutNodeWriteLock(() =>
      useScene.getState().applyNodeChanges({
        create: create.map((node) => ({
          node: PARSERS[node.type as keyof typeof PARSERS].parse(node),
          parentId: levelId as AnyNodeId,
        })),
        update: update as { id: AnyNodeId; data: Partial<AnyNode> }[],
        delete: remove as AnyNodeId[],
      }),
    )
    for (const { finish, by } of slide) movePicture(finish, by)
  })
}

const FIELDS = [
  { key: 'length', label: 'Length' },
  { key: 'width', label: 'Width' },
  { key: 'height', label: 'Ceiling height' },
] as const

const INPUT =
  'w-20 rounded-lg border border-input bg-background px-2 py-1.5 text-right text-sm disabled:opacity-50'
const CHOICE =
  'rounded-lg border border-border px-3 py-1.5 font-medium text-xs hover:bg-accent aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground'
const CORNER_NAMES: Record<Corner, string> = {
  nw: 'Top left',
  ne: 'Top right',
  se: 'Bottom right',
  sw: 'Bottom left',
}

/** In reading order, as they lie on the plan. */
const PLAN_CORNERS = ['nw', 'ne', 'sw', 'se'] as const

/** What is typed, before it is known to be numbers. */
type Draft = Record<keyof RoomSize, string> & {
  cut: { corner: Corner; width: string; length: string } | null
  features: (Pick<Feature, 'id' | 'kind' | 'wall'> & Record<'from' | 'width' | 'depth', string>)[]
  roof: Roof
  /** One for each side the ceiling comes down to. */
  slopes: { wall: SlopeWall; low: string; run: string }[]
  openings: (Pick<RoofOpening, 'id' | 'kind' | 'wall'> &
    Record<'from' | 'width' | 'height' | 'sill', string>)[]
}

type Roof = 'flat' | 'dormer' | 'both' | 'one'
const ROOFS: { id: Roof; name: string; about: string }[] = [
  { id: 'flat', name: 'Flat', about: '' },
  {
    id: 'dormer',
    name: 'Dormer loft',
    about: 'Slopes on one side, with a flat ceiling and a straight wall on the other.',
  },
  {
    id: 'both',
    name: 'Roof window loft',
    about: 'Slopes on both sides, with a flat strip along the middle if there is one.',
  },
  { id: 'one', name: 'One slope', about: 'Runs from a low wall all the way up to the high one.' },
]
const FACING = { n: 's', s: 'n', e: 'w', w: 'e' } as const
const depthOf = (room: { width: number; length: number }, wall: SlopeWall) =>
  wall === 'n' || wall === 's' ? room.length : room.width
const roofOf = (room: RoomInfo): Roof => {
  const slopes = room.shape?.slopes ?? []
  if (!slopes.length) return 'flat'
  if (slopes.length === 2) return 'both'
  return slopes[0]!.run > depthOf(room, slopes[0]!.wall) - 0.005 ? 'one' : 'dormer'
}

const draftOf = (room: RoomInfo): Draft => {
  const { width, length, height, shape } = room
  return {
    width: String(width),
    length: String(length),
    height: String(height),
    cut: shape?.cut
      ? {
          corner: shape.cut.corner,
          width: String(shape.cut.width),
          length: String(shape.cut.length),
        }
      : null,
    features: (shape?.features ?? []).map((one) => ({
      ...one,
      from: String(one.from),
      width: String(one.width),
      depth: String(one.depth),
    })),
    roof: roofOf(room),
    slopes: (shape?.slopes ?? []).map((one) => ({
      wall: one.wall,
      low: String(one.low),
      run: String(one.run),
    })),
    openings: (shape?.openings ?? []).map((one) => ({
      ...one,
      from: String(one.from),
      width: String(one.width),
      height: String(one.height),
      sill: String(one.sill),
    })),
  }
}

function readDraft(draft: Draft): { ok: true; dims: RoomDims } | { ok: false; error: string } {
  const size = parseRoomDims(draft)
  if (!size.ok) return size
  const number = (text: string) => {
    const value = Number(text.trim().replace(',', '.'))
    return text.trim() === '' || !Number.isFinite(value)
      ? Number.NaN
      : Math.round(value * 100) / 100
  }
  const shape: RoomShape = {}
  if (draft.cut) {
    const cut = { ...draft.cut, width: number(draft.cut.width), length: number(draft.cut.length) }
    if (!(cut.width > 0 && cut.length > 0))
      return { ok: false, error: 'Give the missing corner a width and a length in metres.' }
    shape.cut = cut
  }
  if (draft.features.length) {
    shape.features = draft.features.map((one) => ({
      ...one,
      from: number(one.from),
      width: number(one.width),
      depth: number(one.depth),
    }))
    for (const one of shape.features) {
      const what = one.kind === 'chimney' ? 'chimney breast' : 'alcove'
      if (!(one.width > 0 && one.depth > 0))
        return { ok: false, error: `Give the ${what} a width and a depth in metres.` }
      if (!(one.from >= 0))
        return { ok: false, error: `Say how far the ${what} is from the left end of its wall.` }
    }
  }
  if (draft.roof !== 'flat') {
    shape.slopes = draft.slopes.map((one) => ({
      wall: one.wall,
      low: number(one.low),
      run: draft.roof === 'one' ? depthOf(size.dims, one.wall) : number(one.run),
    }))
    for (const one of shape.slopes) {
      if (!(one.low >= 0))
        return { ok: false, error: 'Give the low wall a height in metres, or 0 if there is none.' }
      if (!(one.run > 0))
        return { ok: false, error: 'Say how far in the ceiling reaches its full height.' }
    }
    if (draft.openings.length) {
      shape.openings = draft.openings.map((one) => ({
        ...one,
        from: number(one.from),
        width: number(one.width),
        height: number(one.height),
        sill: number(one.sill),
      }))
      for (const one of shape.openings)
        if (!(one.width > 0 && one.height > 0 && one.sill >= 0 && one.from >= 0))
          return {
            ok: false,
            error: `Fill in all the sizes of the ${one.kind === 'window' ? 'roof window' : 'dormer'}.`,
          }
    }
  }
  const dims: RoomDims = {
    ...size.dims,
    ...(shape.cut || shape.features || shape.slopes ? { shape } : {}),
  }
  const problem = shapeProblem(dims) ?? loftProblem(dims)
  return problem ? { ok: false, error: problem } : { ok: true, dims }
}

/** The part of the floor under a slope, as far as the room goes. */
function under(dims: RoomDims, wall: SlopeWall, run: number): Point[] {
  const across = wall === 'n' || wall === 's' ? dims.width : dims.length
  const spots: Point[] = [
    [0, 0],
    [across, 0],
    [across, run],
    [0, run],
  ]
  return spots.map((p) => fromSide(dims, wall, p))
}

/** The room cut through from one low wall to the wall facing it. */
function SideView({ dims }: { dims: LoftRoom }) {
  const slope = dims.shape?.slopes?.[0]
  if (!slope) return null
  const depth = depthOf(dims, slope.wall)
  const across = slope.wall === 'n' || slope.wall === 's' ? dims.width : dims.length
  // Through a place that is in the room at both ends, so a missing corner does not hide it.
  const outline = roomOutline(dims)
  const u = [0.5, 0.25, 0.75]
    .map((part) => part * across)
    .find((at) =>
      [0.05, depth - 0.05].every((d) =>
        insideRoom(outline, ...fromSide(dims, slope.wall, [at, d])),
      ),
    )
  const line = [0, depth].map((d) => fromSide(dims, slope.wall, [u ?? across / 2, d])) as [
    Point,
    Point,
  ]
  const top = ceilingAlong(dims, ...line)
  const unit = Math.max(depth, dims.height) / 100
  const edge = unit * 11
  const name = (wall: SlopeWall) => outline.sides.find((one) => one.id === wall)?.name ?? ''
  return (
    <>
      <svg
        aria-label="The room from the side"
        className="mt-3 h-36 w-full"
        role="img"
        viewBox={`${-edge} ${-edge} ${depth + edge * 2} ${dims.height + edge * 2}`}
      >
        <polygon
          className="fill-background stroke-foreground"
          points={[
            [0, dims.height],
            ...top.map(({ t, y }) => [t * depth, dims.height - y]),
            [depth, dims.height],
          ]
            .map((p) => p.join(','))
            .join(' ')}
          strokeLinejoin="round"
          strokeWidth={unit * 1.6}
        />
        {([slope.wall, FACING[slope.wall]] as const).map((wall, i) => (
          <text
            className="fill-muted-foreground"
            dominantBaseline="middle"
            fontSize={unit * 6}
            key={wall}
            textAnchor="middle"
            x={i ? depth + unit * 6 : -unit * 6}
            y={dims.height - unit * 4}
          >
            {name(wall).replace('Wall ', '')}
          </text>
        ))}
      </svg>
      <figcaption className="text-center text-muted-foreground text-xs">From the side.</figcaption>
    </>
  )
}

/** The room from above, with its walls numbered, redrawn as the sizes are typed. */
function Plan({ dims }: { dims: RoomDims }) {
  const { polygon, sides, bounds, area } = roomOutline(dims)
  const wide = bounds.maxX - bounds.minX
  const deep = bounds.maxZ - bounds.minZ
  const unit = Math.max(wide, deep) / 100
  const edge = unit * 11
  return (
    <figure>
      <svg
        aria-label="The room from above"
        className="h-56 w-full"
        role="img"
        viewBox={`${bounds.minX - edge} ${bounds.minZ - edge} ${wide + edge * 2} ${deep + edge * 2}`}
      >
        <polygon
          className="fill-background stroke-foreground"
          points={polygon.map((p) => p.join(',')).join(' ')}
          strokeLinejoin="miter"
          strokeWidth={unit * 1.6}
        />
        {(dims.shape?.slopes ?? []).map((slope) => {
          const corners = under(dims, slope.wall, slope.run)
          return (
            <g key={slope.wall}>
              <polygon
                className="fill-foreground/10"
                points={corners.map((p) => p.join(',')).join(' ')}
              />
              {(dims.shape?.openings ?? [])
                .filter((one) => one.wall === slope.wall)
                .map((one) => {
                  const { u0, u1, d0, d1 } = openingHole(dims, slope, one)
                  const spots: Point[] = [
                    [u0, d0],
                    [u1, d0],
                    [u1, d1],
                    [u0, d1],
                  ]
                  return (
                    <polygon
                      className="fill-sky-300/60 stroke-foreground"
                      key={one.id}
                      points={spots.map((p) => fromSide(dims, slope.wall, p).join(',')).join(' ')}
                      strokeWidth={unit * 0.6}
                    />
                  )
                })}
            </g>
          )
        })}
        {sides.map(({ id, name, from, to, inward }) => {
          const behind = (dims.shape?.features ?? [])
            .filter((one) => one.wall === id && one.kind === 'alcove')
            .map((one) => one.depth)
          const out = unit * 6 + Math.max(0, ...behind)
          return (
            <text
              className="fill-muted-foreground"
              dominantBaseline="middle"
              fontSize={unit * 6}
              key={id}
              textAnchor="middle"
              x={(from[0] + to[0]) / 2 - inward[0] * out}
              y={(from[1] + to[1]) / 2 - inward[1] * out}
            >
              {name.replace('Wall ', '')}
            </text>
          )
        })}
      </svg>
      <figcaption className="text-center text-muted-foreground text-xs">
        From above. Floor {area.toFixed(1)} m².
      </figcaption>
      <SideView dims={dims} />
    </figure>
  )
}

function Metres({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <label className="flex items-center justify-between gap-3 text-xs">
      <span>{label}</span>
      <span className="flex items-center gap-1.5">
        <input
          aria-label={`${label} in metres`}
          className={INPUT}
          inputMode="decimal"
          onChange={(event) => onChange(event.target.value)}
          value={value}
        />
        <span className="w-3 text-muted-foreground">m</span>
      </span>
    </label>
  )
}

function PartTitle({ children, onRemove }: { children: string; onRemove: () => void }) {
  return (
    <div className="flex items-center justify-between">
      <h3 className="font-medium text-xs">{children}</h3>
      <button
        className="rounded px-1.5 py-0.5 text-muted-foreground text-xs hover:bg-accent hover:text-foreground"
        onClick={onRemove}
        type="button"
      >
        Remove
      </button>
    </div>
  )
}

function WallChoice({
  label,
  sides,
  value,
  onChange,
}: {
  label: string
  sides: { id: MainWall; name: string }[]
  value: MainWall
  onChange: (wall: MainWall) => void
}) {
  return (
    <label className="flex items-center justify-between gap-3 text-xs">
      <span>{label}</span>
      <select
        className="w-28 rounded-lg border border-input bg-background px-2 py-1.5 text-sm"
        onChange={(event) => onChange(event.target.value as MainWall)}
        value={value}
      >
        {sides.map((side) => (
          <option key={side.id} value={side.id}>
            {side.name}
          </option>
        ))}
      </select>
    </label>
  )
}

function DimensionsDialog({ room, onClose }: { room: RoomInfo; onClose: () => void }) {
  const [draft, setDraft] = useState(() => draftOf(room))
  const [refused, setRefused] = useState<string | null>(null)
  const read = useMemo(() => readDraft(draft), [draft])
  // While a size is half typed the plan keeps the last one that made sense.
  const [shown, setShown] = useState<RoomDims>(room)
  useEffect(() => {
    if (read.ok) setShown(read.dims)
  }, [read])
  const change = (next: Partial<Draft>) => {
    setRefused(null)
    setDraft((old) => ({ ...old, ...next }))
  }
  const { sides } = roomOutline(shown)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const cutTo = (corner: Corner) =>
    change({
      cut: draft.cut
        ? { ...draft.cut, corner }
        : {
            corner,
            width: (shown.width * 0.4).toFixed(2),
            length: (shown.length * 0.4).toFixed(2),
          },
    })
  /** In the middle of a wall, no wider than suits it. */
  const middleOf = (wall: MainWall, wanted: number) => {
    const side = sides.find((one) => one.id === wall) ?? sides[0]!
    const length = Math.hypot(side.to[0] - side.from[0], side.to[1] - side.from[1])
    const width = Math.min(wanted, length * 0.6)
    return { wall: side.id, from: ((length - width) / 2).toFixed(2), width: width.toFixed(2) }
  }
  const add = (kind: Feature['kind']) => {
    const taken = new Set(draft.features.map((one) => one.wall))
    const wall = (sides.find((one) => !taken.has(one.id)) ?? sides[0]!).id
    const ids = new Set(draft.features.map((one) => one.id))
    let number = 1
    while (ids.has(`f${number}`)) number++
    change({
      features: [
        ...draft.features,
        {
          id: `f${number}`,
          kind,
          ...middleOf(wall, kind === 'chimney' ? 1.4 : 1),
          depth: kind === 'chimney' ? '0.35' : '0.3',
        },
      ],
    })
  }
  const setRoof = (roof: Roof, wall: SlopeWall = draft.slopes[0]?.wall ?? 'n') => {
    if (roof === 'flat') return change({ roof, slopes: [], openings: [] })
    const depth = depthOf(shown, wall)
    const low = Math.min(1, shown.height / 2)
    // As steep as most roofs, and never past the far wall or the slope coming the other way.
    const run = Math.min(shown.height - low, roof === 'both' ? depth / 2 : depth * 0.8)
    const start = { low: low.toFixed(2), run: run.toFixed(2) }
    const walls = roof === 'both' ? [wall, FACING[wall]] : [wall]
    const slopes = walls.map((one, i) => {
      const old = draft.slopes[i]
      const keep = old && (roof !== 'both' || draft.roof === 'both') && draft.roof !== 'one'
      return { ...start, ...(keep ? { low: old.low, run: old.run } : {}), wall: one }
    })
    change({
      roof,
      slopes,
      openings: draft.openings.filter((one) => walls.includes(one.wall)),
    })
  }
  const editSlope = (wall: SlopeWall, next: { low?: string; run?: string }) =>
    change({ slopes: draft.slopes.map((one) => (one.wall === wall ? { ...one, ...next } : one)) })
  const addOpening = (kind: RoofOpening['kind']) => {
    const slope = shown.shape?.slopes?.[0]
    if (!slope) return
    const ids = new Set(draft.openings.map((one) => one.id))
    let number = 1
    while (ids.has(`o${number}`)) number++
    const rise = shown.height - slope.low
    const across = slope.wall === 'n' || slope.wall === 's' ? shown.width : shown.length
    const steep = Math.hypot(rise, slope.run)
    const width = Math.min(kind === 'window' ? 0.78 : 1.4, across * 0.5)
    // Halfway up the slope for a window; a dormer starts just above the low wall.
    const height = kind === 'window' ? Math.min(1.18, steep * 0.7) : slope.low + Math.min(rise, 1.4)
    const sill =
      kind === 'window'
        ? slope.low + ((steep - height) / 2 / steep) * rise
        : Math.min(Math.max(slope.low, 0.8), height - 0.7)
    change({
      openings: [
        ...draft.openings,
        {
          id: `o${number}`,
          kind,
          wall: slope.wall,
          from: ((across - width) / 2).toFixed(2),
          width: width.toFixed(2),
          height: (Math.floor(height * 100) / 100).toFixed(2),
          sill: (Math.ceil(Math.max(slope.low, sill) * 100) / 100).toFixed(2),
        },
      ],
    })
  }
  const editOpening = (id: string, next: Partial<Draft['openings'][number]>) =>
    change({ openings: draft.openings.map((one) => (one.id === id ? { ...one, ...next } : one)) })
  const edit = (id: string, next: Partial<Draft['features'][number]>) =>
    change({ features: draft.features.map((one) => (one.id === id ? { ...one, ...next } : one)) })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!read.ok) return
    try {
      applyResize(room, read.dims)
      // Frame the whole room again: it is a different size now.
      window.dispatchEvent(new CustomEvent(VIEW_EVENT, { detail: 'room' }))
      onClose()
    } catch (caught) {
      setRefused(caught instanceof Error ? caught.message : 'The room could not be changed.')
    }
  }
  const error = refused ?? (read.ok ? null : read.error)

  return createPortal(
    <div
      className="dark fixed inset-0 z-[200] flex bg-black/50 p-3"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <form
        aria-label="Room shape and size"
        className="m-auto flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl"
        onSubmit={submit}
      >
        <header className="border-border border-b px-5 py-3">
          <h2 className="font-semibold text-sm">Room shape and size</h2>
          <p className="mt-0.5 text-muted-foreground text-xs">
            Inside measurements, in metres. Furniture outside the new walls moves back in.
          </p>
        </header>
        <div className="grid min-h-0 flex-1 gap-5 overflow-y-auto p-5 sm:grid-cols-2">
          <div className="sm:sticky sm:top-0 sm:self-start">
            <Plan dims={shown} />
          </div>
          <div className="flex flex-col gap-5">
            <section className="flex flex-col gap-2">
              <div className="flex gap-2">
                <button
                  aria-pressed={!draft.cut}
                  className={CHOICE}
                  onClick={() =>
                    change({
                      cut: null,
                      features: draft.features.filter((one) => !one.wall.startsWith('x')),
                    })
                  }
                  type="button"
                >
                  Rectangle
                </button>
                <button
                  aria-pressed={Boolean(draft.cut)}
                  className={CHOICE}
                  onClick={() => !draft.cut && cutTo('ne')}
                  type="button"
                >
                  L-shape
                </button>
              </div>
              {FIELDS.map(({ key, label }) => (
                <Metres
                  key={key}
                  label={draft.cut && key !== 'height' ? `Longest ${label.toLowerCase()}` : label}
                  onChange={(value) => change({ [key]: value })}
                  value={draft[key]}
                />
              ))}
              <p className="text-muted-foreground text-xs">
                Length and width {ROOM_LIMITS.width.min}–{ROOM_LIMITS.width.max} m, ceiling{' '}
                {ROOM_LIMITS.height.min}–{ROOM_LIMITS.height.max} m.
              </p>
            </section>
            {draft.cut && (
              <section className="flex flex-col gap-2">
                <h3 className="font-medium text-xs">Missing corner</h3>
                <div className="grid grid-cols-2 gap-2">
                  {PLAN_CORNERS.map((corner) => (
                    <button
                      aria-pressed={draft.cut?.corner === corner}
                      className={CHOICE}
                      key={corner}
                      onClick={() => cutTo(corner)}
                      type="button"
                    >
                      {CORNER_NAMES[corner]}
                    </button>
                  ))}
                </div>
                <Metres
                  label="Across"
                  onChange={(width) => change({ cut: { ...draft.cut!, width } })}
                  value={draft.cut.width}
                />
                <Metres
                  label="Down"
                  onChange={(length) => change({ cut: { ...draft.cut!, length } })}
                  value={draft.cut.length}
                />
              </section>
            )}
            {draft.features.map((one) => (
              <section
                aria-label={one.kind === 'chimney' ? 'Chimney breast' : 'Alcove'}
                className="flex flex-col gap-2"
                key={one.id}
              >
                <PartTitle
                  onRemove={() =>
                    change({ features: draft.features.filter((other) => other.id !== one.id) })
                  }
                >
                  {one.kind === 'chimney' ? 'Chimney breast' : 'Alcove'}
                </PartTitle>
                <WallChoice
                  label="On"
                  onChange={(wall) => edit(one.id, middleOf(wall, Number(one.width) || 1))}
                  sides={sides}
                  value={one.wall}
                />
                <Metres
                  label="Width"
                  onChange={(width) => edit(one.id, { width })}
                  value={one.width}
                />
                <Metres
                  label={one.kind === 'chimney' ? 'Comes forward' : 'Goes back'}
                  onChange={(depth) => edit(one.id, { depth })}
                  value={one.depth}
                />
                <Metres
                  label="From the left end, facing it"
                  onChange={(from) => edit(one.id, { from })}
                  value={one.from}
                />
              </section>
            ))}
            {draft.features.length < MAX_FEATURES && (
              <div className="flex flex-wrap gap-2">
                <button className={CHOICE} onClick={() => add('chimney')} type="button">
                  Add chimney breast
                </button>
                <button className={CHOICE} onClick={() => add('alcove')} type="button">
                  Add alcove
                </button>
              </div>
            )}
            <section className="flex flex-col gap-2 border-border border-t pt-4">
              <h3 className="font-medium text-xs">Ceiling</h3>
              <div className="grid grid-cols-2 gap-2">
                {ROOFS.map((one) => (
                  <button
                    aria-pressed={draft.roof === one.id}
                    className={CHOICE}
                    key={one.id}
                    onClick={() => draft.roof !== one.id && setRoof(one.id)}
                    type="button"
                  >
                    {one.name}
                  </button>
                ))}
              </div>
              {draft.roof !== 'flat' && (
                <>
                  <p className="text-muted-foreground text-xs">
                    {ROOFS.find((one) => one.id === draft.roof)?.about}
                  </p>
                  <WallChoice
                    label="Slopes down to"
                    onChange={(wall) => setRoof(draft.roof, wall as SlopeWall)}
                    sides={sides.filter((side) => side.id.length === 1)}
                    value={draft.slopes[0]!.wall}
                  />
                </>
              )}
              {draft.slopes.map((one) => {
                const wall = sides.find((side) => side.id === one.wall)?.name ?? 'the wall'
                return (
                  <div className="flex flex-col gap-2" key={one.wall}>
                    <Metres
                      label={`Height of ${wall}`}
                      onChange={(low) => editSlope(one.wall, { low })}
                      value={one.low}
                    />
                    {draft.roof !== 'one' && (
                      <Metres
                        label={`Full height, in from ${wall}`}
                        onChange={(run) => editSlope(one.wall, { run })}
                        value={one.run}
                      />
                    )}
                  </div>
                )
              })}
            </section>
            {draft.openings.map((one) => {
              const what = one.kind === 'window' ? 'Roof window' : 'Dormer'
              return (
                <section aria-label={what} className="flex flex-col gap-2" key={one.id}>
                  <PartTitle
                    onRemove={() =>
                      change({ openings: draft.openings.filter((other) => other.id !== one.id) })
                    }
                  >
                    {what}
                  </PartTitle>
                  {draft.slopes.length > 1 && (
                    <WallChoice
                      label="In the slope above"
                      onChange={(wall) => editOpening(one.id, { wall: wall as SlopeWall })}
                      sides={sides.filter((side) =>
                        draft.slopes.some((slope) => slope.wall === side.id),
                      )}
                      value={one.wall}
                    />
                  )}
                  <Metres
                    label="Width"
                    onChange={(width) => editOpening(one.id, { width })}
                    value={one.width}
                  />
                  <Metres
                    label={one.kind === 'window' ? 'Length up the slope' : 'Ceiling height in it'}
                    onChange={(height) => editOpening(one.id, { height })}
                    value={one.height}
                  />
                  <Metres
                    label="Starts above the floor"
                    onChange={(sill) => editOpening(one.id, { sill })}
                    value={one.sill}
                  />
                  <Metres
                    label="From the left end, facing it"
                    onChange={(from) => editOpening(one.id, { from })}
                    value={one.from}
                  />
                </section>
              )
            })}
            {draft.roof !== 'flat' && draft.openings.length < MAX_ROOF_OPENINGS && (
              <div className="flex flex-wrap gap-2">
                <button className={CHOICE} onClick={() => addOpening('window')} type="button">
                  Add roof window
                </button>
                <button className={CHOICE} onClick={() => addOpening('dormer')} type="button">
                  Add small dormer
                </button>
              </div>
            )}
          </div>
        </div>
        <footer className="flex flex-wrap items-center justify-end gap-2 border-border border-t px-5 py-3">
          {error && (
            <p className="mr-auto font-medium text-destructive text-xs" role="alert">
              {error}
            </p>
          )}
          <button
            className="rounded-lg border border-border px-3 py-1.5 font-medium text-xs hover:bg-accent"
            onClick={onClose}
            type="button"
          >
            Cancel
          </button>
          <button
            className="rounded-lg bg-primary px-3 py-1.5 font-medium text-primary-foreground text-xs hover:bg-primary/90 disabled:opacity-50"
            disabled={!read.ok}
            type="submit"
          >
            Apply
          </button>
        </footer>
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
        Room shape and size
      </button>
      {open && <DimensionsDialog onClose={() => setOpen(false)} room={room} />}
    </>
  )
}
