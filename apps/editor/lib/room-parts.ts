// What Pascal draws for the parts of a room under a roof: each slope, roof window and dormer is a solid whose
// faces take paint, each wall is trimmed to the ceiling over it, and the flat ceiling is cut back to where it
// still is flat. Plain nodes, so a new room and a changed one are made the same way.

import {
  alongSide,
  ceilingAlong,
  fromSide,
  type LoftRoom,
  loftParts,
  type PartFace,
  type Point3,
} from './room-loft'
import { type Point, type RoomFace, roomOutline } from './room-shape'

type Node = { id: string; type: string } & Record<string, unknown>
export type PartNode = {
  key: string
  type: 'block' | 'floor-opening'
  /** What follows the shape; paint and the id are kept by whoever holds the node. */
  data: Record<string, unknown>
  /** Only for a part that is new. */
  starts?: Record<string, unknown>
}

/** A solid is placed from the level itself; the finished floor is the top of the slab, this much higher. */
export const FLOOR_BUILD_UP = 0.05

/** What a slope or dormer looks like until it is painted; nobody chose it, so it is not charged. */
export const BARE_PLASTER = '#f3f1ec'
const TRIM_COLOUR = '#f4f2ee'
const PANE_COLOUR = '#cfe2f1'
const SLOT_NAMES: Record<string, string> = {
  body: 'Surface',
  ceiling: 'Dormer ceiling',
  trim: 'Frame',
  pane: 'Glass',
}

function topology(faces: PartFace[]) {
  const vertices: { id: string; position: Point3 }[] = []
  const known = new Map<string, string>()
  const vertex = (point: Point3) => {
    const position = point.map((v) => Math.round(v * 1e5) / 1e5 || 0) as Point3
    const place = position.join()
    let id = known.get(place)
    if (!id) {
      id = `v${vertices.length}`
      known.set(place, id)
      vertices.push({ id, position })
    }
    return id
  }
  const edges = new Map<string, { id: string; vertexIds: [string, string] }>()
  const made = faces.map((face, i) => {
    const vertexIds = face.points.map(vertex)
    for (const [k, a] of vertexIds.entries()) {
      const b = vertexIds[(k + 1) % vertexIds.length]!
      const key = [a, b].sort().join()
      if (!edges.has(key)) edges.set(key, { id: `e${edges.size}`, vertexIds: [a, b] })
    }
    return { id: `f${i}`, vertexIds, materialSlot: face.slot }
  })
  return { vertices, edges: [...edges.values()], faces: made }
}

/** How far past the room a cut in the flat ceiling runs, so nothing of it is left over the walls. */
const PAST = 0.5

export function roomParts(room: LoftRoom): PartNode[] {
  const { bounds } = roomOutline(room)
  const parts = loftParts(room).map((part): PartNode => {
    const slots = new Set(part.faces.map((face) => face.slot))
    return {
      key: part.key,
      type: 'block',
      data: {
        name: part.name,
        position: [0, FLOOR_BUILD_UP, 0],
        rotation: 0,
        // On the level itself: the floor made for the room must not lift it.
        supportSlabId: 'ground',
        topology: topology(part.faces),
        slotNames: Object.fromEntries(
          [...new Set(['body', ...slots])].map((slot) => [slot, SLOT_NAMES[slot] ?? slot]),
        ),
      },
      starts: {
        slots: {
          ...(slots.has('body') ? { body: BARE_PLASTER } : {}),
          ...(slots.has('ceiling') ? { ceiling: BARE_PLASTER } : {}),
          ...(slots.has('trim') ? { trim: TRIM_COLOUR } : {}),
          ...(slots.has('pane') ? { pane: PANE_COLOUR } : {}),
        },
      },
    }
  })
  const cuts = (room.shape?.slopes ?? []).map((slope): PartNode => {
    const corners = [
      [bounds.minX, bounds.minZ],
      [bounds.maxX, bounds.maxZ],
    ].map((p) => alongSide(room, slope.wall, p as Point))
    const [u0, u1] = [
      Math.min(corners[0]![0], corners[1]![0]) - PAST,
      Math.max(corners[0]![0], corners[1]![0]) + PAST,
    ]
    const place = (u: number, d: number) =>
      fromSide(room, slope.wall, [u, d]).map((v) => Math.round(v * 1e5) / 1e5 || 0) as Point
    return {
      key: `cut-${slope.wall}`,
      type: 'floor-opening',
      data: {
        name: 'Under the roof',
        polygon: [place(u0, -PAST), place(u1, -PAST), place(u1, slope.run), place(u0, slope.run)],
        drawnOn: 'ceiling',
        cutsAdjacent: false,
        source: 'room-shape',
      },
    }
  })
  return [...parts, ...cuts]
}

/** The key of a part made here, on any node that is one. */
export function partKeyOf(node: object): string | null {
  const { metadata } = node as { metadata?: { roomPart?: unknown } | null }
  const key = metadata?.roomPart
  return typeof key === 'string' ? key : null
}

/** The most a wall leaves under its trimmed top between two places along it. */
export function topOver(
  wall: { topProfile?: [number, number][]; height?: number },
  u0: number,
  u1: number,
) {
  const profile = wall.topProfile
  if (!profile) return wall.height ?? Number.POSITIVE_INFINITY
  const at = (u: number) => {
    const next = profile.findIndex(([x]) => x >= u)
    if (next === 0) return profile[0]![1]
    if (next < 0) return profile.at(-1)![1]
    const [a, b] = [profile[next - 1]!, profile[next]!]
    return a[1] + ((b[1] - a[1]) * (u - a[0])) / (b[0] - a[0] || 1)
  }
  return Math.min(at(u0), at(u1), ...profile.filter(([u]) => u > u0 && u < u1).map(([, y]) => y))
}

/** The outline a wall's top is trimmed to, in the wall's own measure; undefined where the ceiling is flat over it. */
export function wallTopProfile(
  room: LoftRoom,
  face: RoomFace,
  start: Point,
  end: Point,
): [number, number][] | undefined {
  const points = ceilingAlong(room, face.from, face.to)
  if (points.every(({ y }) => y > room.height - 1e-6)) return undefined
  const length = Math.hypot(end[0] - start[0], end[1] - start[1])
  const along = [(end[0] - start[0]) / length, (end[1] - start[1]) / length] as const
  return points
    .map(({ t, y }): [number, number] => {
      const x = face.from[0] + (face.to[0] - face.from[0]) * t
      const z = face.from[1] + (face.to[1] - face.from[1]) * t
      const u = (x - start[0]) * along[0] + (z - start[1]) * along[1]
      return [Math.round(u * 1e5) / 1e5, Math.round(y * 1e5) / 1e5]
    })
    .sort((a, b) => a[0] - b[0])
}

/** The writes that make the parts standing in a room match its shape. */
export function planParts(
  nodes: Readonly<Record<string, Node>>,
  levelId: string,
  room: LoftRoom,
  newId: (type: PartNode['type']) => string,
) {
  const wanted = new Map(roomParts(room).map((part) => [part.key, part]))
  const update: { id: string; data: Record<string, unknown> }[] = []
  const remove: string[] = []
  for (const node of Object.values(nodes)) {
    const key = partKeyOf(node)
    if (!key) continue
    const part = wanted.get(key)
    if (part && part.type === node.type) {
      update.push({ id: node.id, data: part.data })
      wanted.delete(key)
    } else remove.push(node.id)
  }
  const create = [...wanted.values()].map(
    (part): Node => ({
      id: newId(part.type),
      type: part.type,
      parentId: levelId,
      ...part.data,
      ...part.starts,
      metadata: { roomPart: part.key },
    }),
  )
  return { update, create, remove }
}
