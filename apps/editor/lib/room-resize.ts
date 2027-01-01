// Changing the size or shape of a customer's room: the writes that move, add and remove its walls and carry
// whatever stood on them. Plain data in, plain writes out; the floor, ceiling and room polygon follow from
// the walls through Pascal's own reconciler.

import { fitFloorItem } from './customer-nav'
import { headroomOver, loftProblem } from './room-loft'
import { planParts, wallTopProfile } from './room-parts'
import {
  type MainWall,
  type RoomFace,
  type RoomOutline,
  type RoomShape,
  roomOutline,
  shapeProblem,
  wallLines,
} from './room-shape'

export type RoomSize = { width: number; length: number; height: number }
export type RoomDims = RoomSize & { shape?: RoomShape }

export const ROOM_LIMITS = {
  width: { min: 1, max: 50 },
  length: { min: 1, max: 50 },
  height: { min: 2, max: 6 },
} as const

type Node = { id: string; type: string; parentId?: string | null } & Record<string, unknown>
export type NodeWrite = { id: string; data: Record<string, unknown> }
export type RoomPlan = {
  update: NodeWrite[]
  create: Node[]
  remove: string[]
  /** Pictures are laid out by where they are in the room, so one on a wall that moves along itself is shifted with it. */
  slide: { finish: string; by: number }[]
}

/** A typed dimension in metres, or the message that says what is wrong with it. */
export function parseRoomDims(
  raw: Record<keyof RoomSize, string>,
): { ok: true; dims: RoomSize } | { ok: false; error: string } {
  const names = { width: 'Width', length: 'Length', height: 'Ceiling height' } as const
  const dims = {} as RoomSize
  for (const key of ['width', 'length', 'height'] as const) {
    const text = raw[key].trim().replace(',', '.')
    const value = Number(text)
    const { min, max } = ROOM_LIMITS[key]
    if (text === '' || !Number.isFinite(value))
      return { ok: false, error: `${names[key]} must be a number in metres.` }
    if (value < min || value > max)
      return { ok: false, error: `${names[key]} must be between ${min} and ${max} metres.` }
    dims[key] = Math.round(value * 100) / 100
  }
  return { ok: true, dims }
}

type Point = [number, number]
type Position = [number, number, number]

// Rooms made before walls carried their place are plain rectangles, told apart by where each wall runs.
function sideOf(start: Point, end: Point): MainWall | null {
  const level = (a: number, b: number) => Math.abs(a - b) < 1e-6
  if (level(start[1], end[1])) return start[1] < 0 ? 'n' : 's'
  if (level(start[0], end[0])) return start[0] < 0 ? 'w' : 'e'
  return null
}

/** Which face of the room's outline a wall is. */
export function faceKeyOf(wall: object): string | null {
  const { start, end, metadata } = wall as { start: Point; end: Point; metadata?: unknown }
  const saved = (metadata as { roomFace?: unknown } | undefined)?.roomFace
  return typeof saved === 'string' ? saved : sideOf(start, end)
}

const MARGIN = 0.05
const clamp = (value: number, low: number, high: number) =>
  low > high ? (low + high) / 2 : Math.min(high, Math.max(low, value))
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1]
const less = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]]

/** What a new piece of wall takes from the wall it is cut from: its finish, but not pictures laid out for the old size. */
const FINISH = [
  'thickness',
  'material',
  'materialPreset',
  'interiorMaterial',
  'interiorMaterialPreset',
  'exteriorMaterial',
  'exteriorMaterialPreset',
  'slots',
  'legacyFaceMaterials',
] as const

type Line = { face: RoomFace; start: Point; end: Point; forward: boolean; id: string }

export function planRoomResize({
  nodes,
  siteId,
  levelId,
  current,
  next,
  newId,
}: {
  nodes: Readonly<Record<string, Node>>
  siteId: string
  levelId: string
  current: RoomDims
  next: RoomDims
  newId: (type: 'wall' | 'block' | 'floor-opening') => string
}): RoomPlan {
  const level = nodes[levelId]
  const site = nodes[siteId]
  if (!level || !site) throw new Error('The room is not loaded.')
  const problem = shapeProblem(next) ?? loftProblem(next)
  if (problem) throw new Error(problem)

  // The storey plane is the clear height plus the floor build-up the room was made with.
  const plane = (level.height as number) - current.height + next.height
  const update: NodeWrite[] = [{ id: levelId, data: { height: plane } }]
  const create: Node[] = []
  const slide: RoomPlan['slide'] = []

  const before = roomOutline(current)
  const after = roomOutline(next)
  const standing = new Map<string, Node>()
  for (const wall of Object.values(nodes)) {
    if (wall.type !== 'wall' || wall.parentId !== levelId) continue
    const key = faceKeyOf(wall)
    if (!key || standing.has(key) || !before.faces.some((face) => face.key === key))
      throw new Error('The walls of this room were changed by hand, so it cannot be resized here.')
    standing.set(key, wall)
  }
  if (standing.size !== before.faces.length)
    throw new Error('A wall of this room is missing, so it cannot be resized here.')

  const oldLines = new Map<string, Line>()
  for (const face of before.faces) {
    const wall = standing.get(face.key)!
    const [start, end] = [wall.start as Point, wall.end as Point]
    oldLines.set(face.key, { face, start, end, forward: runsWith(start, end, face), id: wall.id })
  }

  const cutUp = ({ shape }: RoomDims) => JSON.stringify([shape?.cut, shape?.features])
  const split = cutUp(current) !== cutUp(next)
  const newLines = new Map<string, Line>()
  const donors = new Map<string, string>()
  const thicknessOf = (wall: Node) => (wall.thickness as number | undefined) ?? 0.1
  const thickness = thicknessOf([...standing.values()][0]!)
  for (const { face, start, end } of wallLines(next, thickness)) {
    const own = standing.get(face.key)
    const from = own ?? donor(face, before, standing)
    // Keep each wall's own direction, whichever way it was drawn.
    const forward = oldLines.get(faceKeyOf(from)!)!.forward
    const line = { start: forward ? start : end, end: forward ? end : start }
    const place = {
      ...line,
      height: plane,
      name: face.name,
      topProfile: wallTopProfile(next, face, line.start, line.end),
    }
    const metadata = { ...((from.metadata as object | undefined) ?? {}), roomFace: face.key }
    const id = own?.id ?? newId('wall')
    if (own) {
      const moved = split && Math.abs(oldLines.get(face.key)!.face.length - face.length) > 1e-6
      const regions = own.faceRegions as { finish: string }[] | undefined
      if (!moved) {
        const by = mapAcross(face, line.start) - mapAcross(face, own.start as Point)
        if (Math.abs(by) > 1e-6) for (const { finish } of regions ?? []) slide.push({ finish, by })
      }
      update.push({
        id,
        data: {
          ...place,
          metadata,
          // A picture laid across the whole wall cannot stay on a piece of it.
          ...(moved && regions?.length ? { faceRegions: [] } : {}),
        },
      })
    } else {
      const finish = Object.fromEntries(
        FINISH.filter((key) => from[key] !== undefined).map((key) => [key, from[key]]),
      )
      donors.set(id, from.id)
      create.push({
        id,
        type: 'wall',
        parentId: levelId,
        ...finish,
        ...place,
        metadata,
        children: [],
      })
    }
    newLines.set(face.key, { face, ...line, forward, id })
  }
  const remove = [...standing].filter(([key]) => !newLines.has(key)).map(([, wall]) => wall.id)

  for (const [key, wall] of standing) {
    const old = oldLines.get(key)!
    for (const child of childrenOf(nodes, wall)) {
      const position = child.position as Position | undefined
      if (!position) continue
      const opening = child.type === 'door' || child.type === 'window'
      const width = opening
        ? ((child.width as number | undefined) ?? 0.9)
        : ((child.asset as { dimensions?: Position } | undefined)?.dimensions?.[0] ?? 0)
      const same = newLines.get(key)
      if (same && !split) {
        // The same walls at another size: it keeps its distance from the wall's start, held inside a shorter wall.
        if (!opening) continue
        const half = width / 2
        const along = clamp(position[0], half + MARGIN, same.face.length - half - MARGIN)
        if (along !== position[0])
          update.push({ id: child.id, data: { position: [along, position[1], position[2]] } })
        continue
      }
      const spot = pointOn(old, position[0])
      const target =
        same && same.face.key.includes('-') && !isStretch(same.face)
          ? same
          : hostFor(after, newLines, old.face.wall, spot, opening ? width / 2 + MARGIN : 0, {
              what: child.type,
              wall: before.sides.find((side) => side.id === old.face.wall)!.name,
              // A wall that is gone altogether gives what was on it to the nearest one.
              opening,
            })
      const reach = less(target.end, target.start)
      const axis = Math.hypot(...reach)
      const dir: Point = [reach[0] / axis, reach[1] / axis]
      const inset = Math.min(
        dot(less(target.face.from, target.start), dir),
        dot(less(target.face.to, target.start), dir),
      )
      const half = width / 2
      const margin = opening ? MARGIN : 0
      const along = clamp(
        dot(less(spot, target.start), dir),
        inset + half + margin,
        inset + target.face.length - half - margin,
      )
      const data: Record<string, unknown> = { position: [along, position[1], position[2]] }
      if (target.id !== child.parentId) {
        data.parentId = target.id
        const made = create.find((wall) => wall.id === target.id)
        if (made) (made.children as string[]).push(child.id)
      }
      if (child.wallId !== undefined && child.wallId !== target.id) data.wallId = target.id
      if (child.wallT !== undefined) data.wallT = along / axis
      if (Math.abs(along - position[0]) > 1e-6 || data.parentId) update.push({ id: child.id, data })
    }
  }

  // Nothing on a wall may stick up through the roof: pictures come down, a door or window has to be moved first.
  const moved = new Map(update.map((one) => [one.id, one.data]))
  if (next.shape?.slopes?.length)
    for (const line of newLines.values())
      for (const child of [...standing.values()].flatMap((wall) => childrenOf(nodes, wall))) {
        const data = moved.get(child.id)
        const position = (data?.position ?? child.position) as Position | undefined
        if (!position || ((data?.parentId ?? child.parentId) as string) !== line.id) continue
        const opening = child.type === 'door' || child.type === 'window'
        const [wide, tall] = opening
          ? [(child.width as number | undefined) ?? 0.9, (child.height as number | undefined) ?? 2]
          : ((child.asset as { dimensions?: Position } | undefined)?.dimensions ?? [0, 0])
        const at = pointOn(line, position[0])
        const along = dot(less(at, line.face.from), [
          (line.face.to[0] - line.face.from[0]) / line.face.length,
          (line.face.to[1] - line.face.from[1]) / line.face.length,
        ])
        const room = headroomOver(
          next,
          line.face.from,
          line.face.to,
          along - wide / 2,
          along + wide / 2,
        )
        const top = position[1] + (opening ? tall / 2 : tall)
        if (top <= room + 1e-3) continue
        if (opening)
          throw new Error(
            `There is a ${child.type} on ${line.face.name} that would stand higher than the sloping ceiling there. Move or remove it first.`,
          )
        const lower: Position = [position[0], Math.max(0, position[1] - (top - room)), position[2]]
        if (data) data.position = lower
        else update.push({ id: child.id, data: { position: lower } })
      }

  // Furniture stays where it is unless it would stand outside the new walls.
  const insideX = next.width / 2 - MARGIN
  const insideZ = next.length / 2 - MARGIN
  const wallIds = new Set([...standing.values()].map((wall) => wall.id))
  for (const node of Object.values(nodes)) {
    if (node.type !== 'item' || wallIds.has(node.parentId ?? '')) continue
    const asset = node.asset as { attachTo?: string; dimensions?: Position } | undefined
    const position = node.position as Position | undefined
    if (!position) continue
    const hung = asset?.attachTo === 'ceiling'
    if (!hung && (node.parentId !== levelId || asset?.attachTo)) continue
    if (hung && !next.shape) continue
    const [wide = 1, tall = 1, deep = 1] = asset?.dimensions ?? []
    const spin = (node.rotation as Position | undefined)?.[1] ?? 0
    const put = next.shape
      ? fitFloorItem(
          next,
          // Something on the ceiling has to stay where it is flat.
          { width: wide, depth: deep, height: hung ? next.height : tall },
          { x: position[0], z: position[2], spin },
        )
      : { x: clamp(position[0], -insideX, insideX), z: clamp(position[2], -insideZ, insideZ) }
    if (put.x !== position[0] || put.z !== position[2])
      update.push({ id: node.id, data: { position: [put.x, position[1], put.z] } })
  }

  // Paint on one wall is kept with the room, by wall: a new piece takes the paint of the wall it came from.
  for (const node of Object.values(nodes)) {
    const painted = node.wallOverrides as { wallId: string }[] | undefined
    if (node.type !== 'zone' || !painted?.length || (!donors.size && !remove.length)) continue
    update.push({
      id: node.id,
      data: {
        wallOverrides: [
          ...painted.filter((one) => !remove.includes(one.wallId)),
          ...[...donors.keys()].flatMap((id) =>
            painted
              .filter((one) => one.wallId === donors.get(id))
              .map((one) => ({ ...one, wallId: id })),
          ),
        ],
      },
    })
  }

  const parts = planParts(nodes, levelId, next, newId)
  update.push(...parts.update)
  create.push(...parts.create)
  remove.push(...parts.remove)

  const info = (site.metadata as { propertyRoom?: Record<string, unknown> } | undefined)
    ?.propertyRoom
  const { shape: _old, ...kept } = info ?? {}
  const { shape, ...size } = next
  update.push({
    id: siteId,
    data: {
      metadata: {
        ...(site.metadata as object),
        propertyRoom: { ...kept, ...size, ...(shape ? { shape } : {}) },
      },
    },
  })
  return { update, create, remove, slide }
}

/** How far along a wall's picture coordinates a point is: the rule of `artworkMaterial` in `artwork-on-wall`. */
function mapAcross({ inward }: RoomFace, [x, z]: Point) {
  if (Math.abs(inward[0]) >= Math.abs(inward[1])) return inward[0] >= 0 ? z : -z
  return inward[1] >= 0 ? x : -x
}

const runsWith = (start: Point, end: Point, face: RoomFace) =>
  dot(less(end, start), less(face.to, face.from)) > 0

const childrenOf = (nodes: Readonly<Record<string, Node>>, wall: Node) =>
  Object.values(nodes).filter(
    (node) =>
      node.parentId === wall.id ||
      ((node.type === 'door' || node.type === 'window') && node.wallId === wall.id),
  )

/** The point on the wall's own line, that far from its start. */
function pointOn(line: Line, along: number): Point {
  const reach = less(line.end, line.start)
  const length = Math.hypot(...reach) || 1
  return [line.start[0] + (reach[0] / length) * along, line.start[1] + (reach[1] / length) * along]
}

/** A stretch of the main wall itself, not a side or front of something on it. */
const isStretch = (face: RoomFace) => /^[a-z]\d?(-\d+)?$/.test(face.key)

/** The wall a new piece takes its finish from: the same main wall, or the one facing the same way that it was cut out of. */
function donor(face: RoomFace, before: RoomOutline, standing: Map<string, Node>): Node {
  const same =
    before.faces.find((old) => old.wall === face.wall) ??
    before.faces
      .filter((old) => dot(old.inward, face.inward) > 0.99)
      .sort((a, b) => far(a, face) - far(b, face))[0]
  return standing.get((same ?? before.faces[0]!).key)!
}
const middle = (face: RoomFace): Point => [
  (face.from[0] + face.to[0]) / 2,
  (face.from[1] + face.to[1]) / 2,
]
const far = (a: RoomFace, b: RoomFace) => Math.hypot(...less(middle(a), middle(b)))

/** The new wall that takes over a door, window or picture: the stretch it falls in on the same main wall. */
function hostFor(
  after: RoomOutline,
  lines: Map<string, Line>,
  wall: MainWall,
  spot: Point,
  clear: number,
  about: { what: string; wall: string; opening: boolean },
): Line {
  const own = after.faces.filter((face) => face.wall === wall)
  const stretches = (own.length ? own : after.faces).filter(isStretch)
  const beyond = (face: RoomFace) => {
    const reach = less(face.to, face.from)
    const dir: Point = [reach[0] / face.length, reach[1] / face.length]
    const at = dot(less(spot, face.from), dir)
    const across = own.length ? 0 : Math.abs(dot(less(spot, face.from), face.inward))
    return Math.max(clear - at, at + clear - face.length, 0) + across
  }
  const best = [...stretches].sort((a, b) => beyond(a) - beyond(b))[0]
  if (!best) throw new Error(`There is no ${about.wall} left to hold what is on it.`)
  // On a wall that still runs its whole way, being off every stretch means standing where the new part goes.
  if (about.opening && own.length > 1 && beyond(best) > 0.02)
    throw new Error(
      `There is a ${about.what} on ${about.wall} where that would go. Move the chimney breast or alcove along, or make it narrower.`,
    )
  return lines.get(best.key)!
}
