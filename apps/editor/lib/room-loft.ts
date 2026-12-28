// The parts of a customer's room under a roof: sloping ceilings, the windows in them and small dormers.
// Everything here is worked out from the room's shape; `room-shape` checks it, `room-parts` turns it into
// what Pascal draws. Heights are above the finished floor.

import type { RoofOpening, ShapedRoom, Slope, SlopeWall } from './room-shape'
import { insideRoom, type Point, type RoomFace, roomOutline } from './room-shape'

export type LoftRoom = ShapedRoom & { height: number }
export type Point3 = [number, number, number]

const EPS = 1e-6

/** A place on the plan as metres to the right along a side of the room, facing it, and metres in from it. */
export function alongSide({ width, length }: ShapedRoom, wall: SlopeWall, [x, z]: Point): Point {
  if (wall === 'n') return [x + width / 2, z + length / 2]
  if (wall === 's') return [width / 2 - x, length / 2 - z]
  if (wall === 'e') return [z + length / 2, width / 2 - x]
  return [length / 2 - z, x + width / 2]
}

export function fromSide({ width, length }: ShapedRoom, wall: SlopeWall, [u, d]: Point): Point {
  if (wall === 'n') return [u - width / 2, d - length / 2]
  if (wall === 's') return [width / 2 - u, length / 2 - d]
  if (wall === 'e') return [width / 2 - d, u - length / 2]
  return [d - width / 2, length / 2 - u]
}

const steepness = (room: LoftRoom, slope: Slope) => (room.height - slope.low) / slope.run

/** The height of the ceiling over a place, leaving small dormers out. */
export function ceilingAt(room: LoftRoom, at: Point) {
  return Math.min(
    room.height,
    ...(room.shape?.slopes ?? []).map(
      (slope) =>
        slope.low + steepness(room, slope) * Math.max(0, alongSide(room, slope.wall, at)[1]),
    ),
  )
}

/** Whether a place is over the roof on the side a part belongs to, looking in through it. */
export function overPart(room: LoftRoom, partKey: string, [x, y, z]: Point3) {
  const { slopes = [], openings = [] } = room.shape ?? {}
  const [kind, id] = partKey.split('-')
  const wall = kind === 'slope' ? id : openings.find((one) => one.id === id)?.wall
  const slope = slopes.find((one) => one.wall === wall)
  if (!slope) return false
  return y > slope.low + steepness(room, slope) * alongSide(room, slope.wall, [x, z])[1]
}

/** Where along a line the ceiling changes: its two ends, and wherever a slope meets the flat ceiling. */
export function ceilingAlong(room: LoftRoom, from: Point, to: Point): { t: number; y: number }[] {
  const ts = new Set([0, 1])
  for (const slope of room.shape?.slopes ?? []) {
    const [a, b] = [from, to].map((p) => alongSide(room, slope.wall, p)[1]) as [number, number]
    for (const edge of [0, slope.run]) {
      const t = (edge - a) / (b - a)
      if (t > EPS && t < 1 - EPS) ts.add(t)
    }
  }
  return [...ts]
    .sort((a, b) => a - b)
    .map((t) => ({
      t,
      y: ceilingAt(room, [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]),
    }))
}

/** The painted area of one wall face, up to the ceiling. */
export function faceArea(room: LoftRoom, face: Pick<RoomFace, 'from' | 'to' | 'length'>) {
  const points = ceilingAlong(room, face.from, face.to)
  return points
    .slice(1)
    .reduce((sum, p, i) => sum + ((p.y + points[i]!.y) / 2) * (p.t - points[i]!.t) * face.length, 0)
}

/** The lowest the ceiling comes over part of a wall face, from `u0` to `u1` metres along it. */
export function headroomOver(room: LoftRoom, from: Point, to: Point, u0: number, u1: number) {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1])
  const at = (u: number): Point => [
    from[0] + ((to[0] - from[0]) * u) / length,
    from[1] + ((to[1] - from[1]) * u) / length,
  ]
  return Math.min(...ceilingAlong(room, at(u0), at(u1)).map((p) => p.y))
}

export type Hole = { u0: number; u1: number; d0: number; d1: number }

/** The hole an opening makes in its slope, seen from above. */
export function openingHole(room: LoftRoom, slope: Slope, opening: RoofOpening): Hole {
  const rise = steepness(room, slope)
  const d0 = (opening.sill - slope.low) / rise
  const deep =
    opening.kind === 'window'
      ? opening.height / Math.hypot(1, rise)
      : (opening.height - opening.sill) / rise
  return { u0: opening.from, u1: opening.from + opening.width, d0, d1: d0 + deep }
}

export type PartFace = { slot: string; points: Point3[] }
export type LoftPart = {
  /** Stays the same while the room is resized, so a slope keeps its paint. */
  key: string
  name: string
  faces: PartFace[]
}

const TRIM = 'trim'
const PANE = 'pane'
const FRAME = 0.05

const between = (list: Iterable<number>, low: number, high: number) => {
  const sorted = [...new Set([low, high, ...list])]
    .filter((v) => v >= low - EPS && v <= high + EPS)
    .sort((a, b) => a - b)
  return sorted.filter((v, i) => i === 0 || v - sorted[i - 1]! > 1e-4)
}

/** A framed pane set back in an upright or sloping rectangle, given by a corner and its two sides. */
function paneIn(corner: Point3, across: Point3, up: Point3, back: Point3): PartFace[] {
  const [wide, tall] = [Math.hypot(...across), Math.hypot(...up)]
  const at = (u: number, v: number, set = 1): Point3 => {
    const [a, b] = [u / wide, v / tall]
    return [0, 1, 2].map((i) => corner[i]! + across[i]! * a + up[i]! * b + back[i]! * set) as Point3
  }
  const [u1, v1, f] = [wide, tall, FRAME]
  const ring: [number, number, number, number][] = [
    [0, 0, u1, f],
    [0, v1 - f, u1, v1],
    [0, f, f, v1 - f],
    [u1 - f, f, u1, v1 - f],
  ]
  const flat = ([a, b, c, d]: [number, number, number, number], slot: string): PartFace => ({
    slot,
    points: [at(a, b), at(c, b), at(c, d), at(a, d)],
  })
  const side = (a: Point, b: Point): PartFace => ({
    slot: TRIM,
    points: [at(...a, 0), at(...b, 0), at(...b), at(...a)],
  })
  return [
    side([0, 0], [u1, 0]),
    side([u1, 0], [u1, v1]),
    side([u1, v1], [0, v1]),
    side([0, v1], [0, 0]),
    ...ring.map((one) => flat(one, TRIM)),
    flat([f, f, u1 - f, v1 - f], PANE),
  ].map((face) => facing(face, at(u1 / 2, v1 / 2, -1)))
}

const DORMER_MARGIN = 0.12
const WINDOW_BACK = 0.12
const DORMER_WINDOW_BACK = 0.08

/** Every part of the room under the roof that is not one of its walls or its flat ceiling. */
export function loftParts(room: LoftRoom): LoftPart[] {
  const outline = roomOutline(room)
  const openings = room.shape?.openings ?? []
  const nth = (one: RoofOpening) => {
    const kin = openings.filter((other) => other.kind === one.kind)
    return kin.length > 1 ? ` ${kin.indexOf(one) + 1}` : ''
  }
  return (room.shape?.slopes ?? []).flatMap((slope): LoftPart[] => {
    const rise = steepness(room, slope)
    const lift = (d: number) => slope.low + rise * d
    const place = (u: number, d: number, y = lift(d)): Point3 => {
      const [x, z] = fromSide(room, slope.wall, [u, d])
      return [x, y, z]
    }
    const mine = openings.filter((one) => one.wall === slope.wall)
    const holes = mine.map((one) => openingHole(room, slope, one))
    const corners = outline.polygon.map((p) => alongSide(room, slope.wall, p))
    const reach = corners.map((p) => p[0])
    const us = between(
      [...reach, ...holes.flatMap((h) => [h.u0, h.u1])],
      Math.min(...reach),
      Math.max(...reach),
    )
    const ds = between(
      [...corners.map((p) => p[1]), ...holes.flatMap((h) => [h.d0, h.d1])],
      0,
      slope.run,
    )
    const faces: PartFace[] = []
    for (const [i, u0] of us.slice(0, -1).entries())
      for (const [j, d0] of ds.slice(0, -1).entries()) {
        const [u1, d1] = [us[i + 1]!, ds[j + 1]!]
        const [u, d] = [(u0 + u1) / 2, (d0 + d1) / 2]
        if (!insideRoom(outline, ...fromSide(room, slope.wall, [u, d]))) continue
        if (holes.some((h) => u > h.u0 && u < h.u1 && d > h.d0 && d < h.d1)) continue
        const points = [place(u0, d0), place(u1, d0), place(u1, d1), place(u0, d1)]
        faces.push(facing({ slot: 'body', points }, place(u, d, -1)))
      }
    const side = outline.sides.find((one) => one.id === slope.wall)
    const parts: LoftPart[] = [
      { key: `slope-${slope.wall}`, name: `Slope above ${side?.name ?? 'the wall'}`, faces },
    ]
    for (const [i, one] of mine.entries()) {
      const { u0, u1, d0, d1 } = holes[i]!
      const less = (a: Point3, b: Point3) => a.map((v, k) => v - b[k]!) as Point3
      if (one.kind === 'window') {
        const corner = place(u0, d0)
        const [across, up] = [less(place(u1, d0), corner), less(place(u0, d1), corner)]
        // Square to the slope, up and away from the room.
        const [ox, oz] = less(place(u0, d0 - 1, 0), place(u0, d0, 0)).filter((_, k) => k !== 1)
        const size = Math.hypot(1, rise)
        const back = [(ox! * rise) / size, 1 / size, (oz! * rise) / size].map(
          (v) => v * WINDOW_BACK,
        ) as Point3
        parts.push({
          key: `window-${one.id}`,
          name: `Roof window${nth(one)}`,
          faces: paneIn(corner, across, up, back),
        })
        continue
      }
      const [low, high] = [one.sill, one.height]
      const m = DORMER_MARGIN
      const front = (u: number, y: number) => place(u, d0, y)
      const rect = (a: number, b: number, c: number, d: number): PartFace => ({
        slot: 'body',
        points: [front(a, b), front(c, b), front(c, d), front(a, d)],
      })
      const corner = front(u0 + m, low + m)
      const inside = place((u0 + u1) / 2, d0 + (d1 - d0) / 3, high - (high - low) / 3)
      parts.push({
        key: `dormer-${one.id}`,
        name: `Dormer${nth(one)}`,
        faces: [
          { slot: 'body', points: [front(u0, low), front(u0, high), place(u0, d1, high)] },
          { slot: 'body', points: [front(u1, low), front(u1, high), place(u1, d1, high)] },
          rect(u0, low, u1, low + m),
          rect(u0, high - m, u1, high),
          rect(u0, low + m, u0 + m, high - m),
          rect(u1 - m, low + m, u1, high - m),
          {
            slot: 'ceiling',
            points: [front(u0, high), front(u1, high), place(u1, d1, high), place(u0, d1, high)],
          },
        ].map((face) => facing(face, inside)),
      })
      parts.push({
        key: `window-${one.id}`,
        name: `Dormer${nth(one)} window`,
        faces: paneIn(
          corner,
          less(front(u1 - m, low + m), corner),
          less(front(u0 + m, high - m), corner),
          less(place(u0, d0 - DORMER_WINDOW_BACK, 0), place(u0, d0, 0)),
        ),
      })
    }
    return parts
  })
}

const cross = (a: Point3, b: Point3): Point3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]

export function faceNormal(points: Point3[]): Point3 {
  const sum: Point3 = [0, 0, 0]
  for (const [i, a] of points.entries()) {
    const c = cross(a, points[(i + 1) % points.length]!)
    for (const k of [0, 1, 2] as const) sum[k] += c[k]
  }
  return sum
}

export const faceSize = (face: PartFace) => Math.hypot(...faceNormal(face.points)) / 2

/** The same face, turned so its front looks at a point. */
function facing(face: PartFace, at: Point3): PartFace {
  const normal = faceNormal(face.points)
  const a = face.points[0]!
  const seen = normal.reduce((sum, v, k) => sum + v * (at[k]! - a[k]!), 0)
  return seen >= 0 ? face : { ...face, points: [...face.points].reverse() }
}

/** What there is to paint under the roof, in square metres. */
export function loftAreas(room: LoftRoom) {
  const sizes = new Map<string, number>()
  for (const part of loftParts(room))
    for (const face of part.faces) {
      const at = `${part.key}:${face.slot}`
      sizes.set(at, (sizes.get(at) ?? 0) + faceSize(face))
    }
  return sizes
}

/** The floor area that has the flat ceiling over it. */
export function flatCeilingArea(room: LoftRoom) {
  const outline = roomOutline(room)
  const slopes = room.shape?.slopes ?? []
  if (!slopes.length) return outline.area
  const wall = slopes[0]!.wall
  const points = outline.polygon.map((p) => alongSide(room, wall, p))
  const depth = wall === 'n' || wall === 's' ? room.length : room.width
  const low = slopes[0]!.run
  const high = depth - (slopes[1]?.run ?? 0)
  const us = between(
    points.map((p) => p[0]),
    -100,
    100,
  )
  const ds = between([...points.map((p) => p[1]), low, high], -100, 100)
  let area = 0
  for (const [i, u] of us.slice(0, -1).entries())
    for (const [j, d] of ds.slice(0, -1).entries()) {
      const at: Point = [(u + us[i + 1]!) / 2, (d + ds[j + 1]!) / 2]
      if (at[1] < low || (slopes[1] && at[1] > high)) continue
      if (insideRoom(outline, ...fromSide(room, wall, at)))
        area += (us[i + 1]! - u) * (ds[j + 1]! - d)
    }
  return area
}

const LEAST_RISE = 0.2
const LEAST_RUN = 0.3
const LEAST_DORMER = 0.6

/** What is wrong with the slopes of a room, in words for the person who typed them; null when they can be built. */
export function loftProblem(room: LoftRoom): string | null {
  const { slopes = [], openings = [], features = [] } = room.shape ?? {}
  const outline = roomOutline(room)
  const named = (wall: SlopeWall) =>
    outline.sides.find((one) => one.id === wall)?.name ?? 'the wall'
  const opposite = { n: 's', s: 'n', e: 'w', w: 'e' } as const
  if (slopes.length === 2 && opposite[slopes[0]!.wall] !== slopes[1]!.wall)
    return 'Two slopes have to face each other.'
  for (const slope of slopes) {
    const depth = slope.wall === 'n' || slope.wall === 's' ? room.length : room.width
    if (slope.low > room.height - LEAST_RISE)
      return `The low wall under the slope has to be lower than the ceiling. Make ${named(slope.wall)} lower.`
    if (slope.run < LEAST_RUN) return 'The slope has to come at least 30 cm into the room.'
    if (slope.run > depth + EPS)
      return `The slope above ${named(slope.wall)} goes further than the room, which is ${depth} m deep there.`
    if (features.some((one) => one.wall === slope.wall && one.kind === 'alcove'))
      return `There is no room for an alcove behind ${named(slope.wall)}, where the roof comes down.`
  }
  if (slopes.length === 2) {
    const depth = slopes[0]!.wall === 'n' || slopes[0]!.wall === 's' ? room.length : room.width
    if (slopes[0]!.run + slopes[1]!.run > depth + EPS)
      return `The two slopes meet before they reach the ceiling. Together they can come ${depth} m into the room.`
  }
  const taken: { hole: Hole; wall: SlopeWall }[] = []
  for (const one of openings) {
    const what = one.kind === 'window' ? 'roof window' : 'dormer'
    const slope = slopes.find((other) => other.wall === one.wall)
    if (!slope) return `The ${what} needs a slope to sit in. Remove it or choose another side.`
    if (one.sill < slope.low - EPS)
      return `The ${what} starts below the slope. Start it at ${slope.low} m or higher.`
    if (one.kind === 'dormer') {
      if (one.height > room.height + EPS) return 'The dormer is higher than the ceiling.'
      if (one.height < one.sill + LEAST_DORMER || one.width < LEAST_DORMER)
        return 'The dormer is too small for a window. Make it wider or its ceiling higher.'
    }
    const hole = openingHole(room, slope, one)
    if (hole.d1 > slope.run + EPS)
      return `The ${what} goes past the top of the slope. Make it shorter or start it lower.`
    const spots: Point[] = [
      [hole.u0, hole.d0],
      [hole.u1, hole.d0],
      [hole.u0, hole.d1],
      [hole.u1, hole.d1],
    ]
    const inset = 0.02
    const middle: Point = [(hole.u0 + hole.u1) / 2, (hole.d0 + hole.d1) / 2]
    // Clear of the walls at its corners, and no corner of the room standing inside it.
    const fits =
      spots.every(([u, d]) =>
        insideRoom(
          outline,
          ...fromSide(room, one.wall, [u + Math.sign(u - middle[0]) * inset, Math.max(d, inset)]),
        ),
      ) &&
      !outline.polygon.some((p) => {
        const [u, d] = alongSide(room, one.wall, p)
        return u > hole.u0 && u < hole.u1 && d > hole.d0 + EPS && d < hole.d1
      })
    if (!fits) return `The ${what} does not fit there. Make it narrower or move it along.`
    if (
      taken.some(
        ({ hole: other, wall }) =>
          wall === one.wall &&
          hole.u0 < other.u1 + inset &&
          other.u0 < hole.u1 + inset &&
          hole.d0 < other.d1 + inset &&
          other.d0 < hole.d1 + inset,
      )
    )
      return `Two roof windows or dormers above ${named(one.wall)} are in the same place. Move one of them.`
    taken.push({ hole, wall: one.wall })
  }
  return null
}
