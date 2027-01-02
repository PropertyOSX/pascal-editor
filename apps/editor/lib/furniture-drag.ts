// Moving furniture with the pointer: where a piece may stand, what it catches on and what is in its way.
// Pure, in the room's own metres (centre 0,0); `components/furniture-mover.tsx` does the pointing and drawing.

import { type Footprint, fitFloorItem, type RoomBox, turnedHalfExtent } from './customer-nav'
import { roomOutline } from './room-shape'

/** How near a wall a piece has to come before it goes flat against it. */
const CATCH = 0.12
/** The gap `fitFloorItem` leaves at a wall. */
const GAP = 0.02
/** Flat enough to stand on, like a rug. */
const FLAT = 0.05
/** Touching is not being in the way. */
const TOUCH = 0.005

export type Spot = { x: number; z: number }

const near = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z) < 1e-4

/** Where a piece goes when the pointer asks for `want`: always in the room, and flat to a wall it is close to. */
export function dragFurniture(room: RoomBox, size: Footprint, spin: number, want: Spot): Spot {
  const fitted = fitFloorItem(room, size, { ...want, spin })
  const half = turnedHalfExtent(size, spin)
  const at = { x: fitted.x, z: fitted.z }
  for (const axis of ['x', 'z'] as const) {
    const i = axis === 'x' ? 0 : 1
    const edges = roomOutline(room)
      .polygon.flatMap((p) => [p[i] - half[axis] - GAP, p[i] + half[axis] + GAP])
      .filter((value) => Math.abs(value - at[axis]) <= CATCH)
      .sort((a, b) => Math.abs(a - at[axis]) - Math.abs(b - at[axis]))
    for (const value of edges) {
      const there = { ...at, [axis]: value }
      // A wall that is not beside it here (the room turns a corner) does not pull it.
      const kept = fitFloorItem(room, size, { ...there, spin })
      if (!near(kept, there)) continue
      const past = fitFloorItem(room, size, {
        ...there,
        [axis]: value + Math.sign(value - at[axis] || 1) * CATCH,
        spin,
      })
      const back = fitFloorItem(room, size, {
        ...there,
        [axis]: value - Math.sign(value - at[axis] || 1) * CATCH,
        spin,
      })
      if (!near(past, there) && !near(back, there)) continue
      at[axis] = value
      break
    }
  }
  return at
}

/**
 * The place on the floor a line of sight asks for. `floor` is where it meets the floor, if it does. A line
 * that leaves the room first, through a wall or over it, asks for the foot of the wall where it left: the
 * floor beyond would send the piece flying off to one side.
 */
export function floorPoint(room: RoomBox, from: Spot, direction: Spot, floor: Spot | null): Spot {
  let [enter, leave] = [0, Number.POSITIVE_INFINITY]
  for (const [axis, half] of [
    ['x', room.width / 2],
    ['z', room.length / 2],
  ] as const) {
    const way = direction[axis]
    if (Math.abs(way) < 1e-9) {
      if (Math.abs(from[axis]) > half) leave = -1
      continue
    }
    const [a, b] = [(-half - from[axis]) / way, (half - from[axis]) / way]
    enter = Math.max(enter, Math.min(a, b))
    leave = Math.min(leave, Math.max(a, b))
  }
  const along = (t: number) => ({ x: from.x + direction.x * t, z: from.z + direction.z * t })
  if (leave < enter) {
    // It passes beside the room: the nearest it comes to the middle.
    const size = direction.x ** 2 + direction.z ** 2 || 1
    const beside = along(Math.max(0, -(from.x * direction.x + from.z * direction.z) / size))
    return floor && Math.hypot(floor.x, floor.z) < Math.hypot(beside.x, beside.z) ? floor : beside
  }
  if (!floor) return along(leave)
  const gone =
    (floor.x - along(leave).x) * direction.x + (floor.z - along(leave).z) * direction.z > 0
  return gone ? along(leave) : floor
}

/** A piece as it stands: its middle, its size and its turn. `base` is how high its underside is. */
export type Standing = Spot & {
  width: number
  depth: number
  height: number
  spin: number
  base: number
  /** Things can be put on it, as on a table. */
  table?: boolean
}

const corners = (one: Standing): [number, number][] => {
  const [c, s] = [Math.cos(one.spin), Math.sin(one.spin)]
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([a, b]) => {
    const [x, z] = [(a! * one.width) / 2, (b! * one.depth) / 2]
    return [one.x + x * c + z * s, one.z - x * s + z * c]
  })
}

/** Whether two pieces stand on the same bit of floor, each at its real angle. */
export function overlap(a: Standing, b: Standing) {
  const [one, two] = [corners(a), corners(b)]
  for (const { spin } of [a, b])
    for (const turn of [0, Math.PI / 2]) {
      const [x, z] = [Math.cos(spin + turn), -Math.sin(spin + turn)]
      const along = (ring: [number, number][]) => ring.map((p) => p[0] * x + p[1] * z)
      const [p, q] = [along(one), along(two)]
      if (Math.max(...p) <= Math.min(...q) + TOUCH || Math.max(...q) <= Math.min(...p) + TOUCH)
        return false
    }
  return true
}

const contains = (one: Standing, { x, z }: Spot) => {
  const [c, s] = [Math.cos(one.spin), Math.sin(one.spin)]
  const [dx, dz] = [x - one.x, z - one.z]
  return Math.abs(dx * c - dz * s) < one.width / 2 && Math.abs(dx * s + dz * c) < one.depth / 2
}

/** A chair pushed in at a table: seat under it, back outside. */
const tucked = (a: Standing, b: Standing) =>
  (b.table && b.height >= 0.6 && a.width * a.depth < b.width * b.depth && !contains(b, a)) ||
  (a.table && a.height >= 0.6 && b.width * b.depth < a.width * a.depth && !contains(a, b))

/** Whether anything is standing where this piece is. */
export const inTheWay = (piece: Standing, others: readonly Standing[]) =>
  piece.height > FLAT &&
  others.some(
    (other) =>
      other.height > FLAT &&
      piece.base < other.base + other.height - TOUCH &&
      other.base < piece.base + piece.height - TOUCH &&
      !tucked(piece, other) &&
      overlap(piece, other),
  )

/** What goes on a table that is big enough for it: what Cocoon says does, or small things when it does not say. */
export const goesOnTop = (
  piece: { width: number; depth: number; height: number },
  top: Footprint,
  allowed?: boolean,
) =>
  (allowed ?? (Math.max(piece.width, piece.depth) <= 0.5 && piece.height <= 0.8)) &&
  piece.width <= top.width &&
  piece.depth <= top.depth
