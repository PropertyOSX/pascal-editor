import { z } from 'zod'

// The shape of a customer's room, seen from above with x to the right and z down the page. Every wall of a
// room is a straight run between two corners, in order clockwise, so standing inside and facing any of them
// its first corner is on the left. A plain room is its width by its length, centred on the origin; a corner
// can be cut out of it (an L-shape), and parts of a wall can stand forward (a chimney breast) or back (an
// alcove). All sizes are clear, inside the plaster.

const metres = z.number().finite().positive().max(50)
const WALL_IDS = ['n', 'e', 's', 'w', 'x1', 'x2'] as const
export type MainWall = (typeof WALL_IDS)[number]
export const CORNERS = ['nw', 'ne', 'se', 'sw'] as const
export type Corner = (typeof CORNERS)[number]
export const MAX_FEATURES = 6
const SLOPE_WALLS = ['n', 'e', 's', 'w'] as const
export type SlopeWall = (typeof SLOPE_WALLS)[number]
export const MAX_ROOF_OPENINGS = 8
const id = z.string().regex(/^[a-z0-9]{1,12}$/)
const height = z.number().finite().min(0).max(20)

export const roomShape = z.object({
  /** The corner taken out of the room, making it an L. */
  cut: z.object({ corner: z.enum(CORNERS), width: metres, length: metres }).optional(),
  features: z
    .array(
      z.object({
        id,
        kind: z.enum(['chimney', 'alcove']),
        wall: z.enum(WALL_IDS),
        /** Distance from the left end of that wall, facing it from inside. */
        from: z.number().finite().min(0).max(50),
        width: metres,
        depth: metres,
      }),
    )
    .max(MAX_FEATURES)
    .optional(),
  /** Under a roof: the ceiling comes down to the wall on one side, or on two facing sides. */
  slopes: z
    .array(
      z.object({
        wall: z.enum(SLOPE_WALLS),
        /** Height of the wall it comes down to; 0 when it meets the floor. */
        low: height,
        /** How far into the room it reaches full height, measured along the floor. */
        run: metres,
      }),
    )
    .max(2)
    .optional(),
  /** Roof windows, and dormers small enough to stand in the middle of a slope. */
  openings: z
    .array(
      z.object({
        id,
        kind: z.enum(['window', 'dormer']),
        wall: z.enum(SLOPE_WALLS),
        /** Distance from the left end of that side of the room, facing it from inside. */
        from: z.number().finite().min(0).max(50),
        width: metres,
        /** Of the window, up the slope; of a dormer, from the floor to its own ceiling. */
        height: metres,
        /** Height above the floor where it starts. */
        sill: height,
      }),
    )
    .max(MAX_ROOF_OPENINGS)
    .optional(),
})
export type RoomShape = z.infer<typeof roomShape>
export type Feature = NonNullable<RoomShape['features']>[number]
export type Slope = NonNullable<RoomShape['slopes']>[number]
export type RoofOpening = NonNullable<RoomShape['openings']>[number]
export type ShapedRoom = { width: number; length: number; shape?: RoomShape }

export type Point = [number, number]
export type RoomFace = {
  /** Stays the same while the room is resized, so a wall keeps its paint. */
  key: string
  wall: MainWall
  name: string
  from: Point
  to: Point
  /** Into the room. */
  inward: Point
  length: number
}
export type RoomSide = { id: MainWall; name: string; from: Point; to: Point; inward: Point }
export type RoomOutline = {
  faces: RoomFace[]
  /** The main walls, as Wall 1, Wall 2 and so on. */
  sides: RoomSide[]
  polygon: Point[]
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  area: number
}

const EPS = 1e-6
const same = (a: Point, b: Point) => Math.abs(a[0] - b[0]) < EPS && Math.abs(a[1] - b[1]) < EPS
const distance = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1])
const direction = (a: Point, b: Point): Point => {
  const length = distance(a, b) || 1
  return [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
}
const step = (from: Point, along: Point, by: number): Point => [
  from[0] + along[0] * by,
  from[1] + along[1] * by,
]
/** Clockwise, the room is always on the right of the way along a wall. */
const intoRoom = (along: Point): Point => [-along[1] || 0, along[0] || 0]

function mainWalls({ width, length, shape }: ShapedRoom): Omit<RoomSide, 'name' | 'inward'>[] {
  const [x, z] = [width / 2, length / 2]
  const box: Record<Corner, Point> = { nw: [-x, -z], ne: [x, -z], se: [x, z], sw: [-x, z] }
  const cut = shape?.cut
  // Each corner as the points it is made of, clockwise.
  const at = (corner: Corner): Point[] => {
    if (cut?.corner !== corner) return [box[corner]]
    const [cx, cz] = box[corner]
    const inX = cx - Math.sign(cx) * cut.width
    const inZ = cz - Math.sign(cz) * cut.length
    return corner === 'ne' || corner === 'sw'
      ? [
          [inX, cz],
          [inX, inZ],
          [cx, inZ],
        ]
      : [
          [cx, inZ],
          [inX, inZ],
          [inX, cz],
        ]
  }
  const ring: { id: MainWall; from: Point; to: Point }[] = []
  const ids: MainWall[] = ['n', 'e', 's', 'w']
  for (const [i, corner] of CORNERS.entries()) {
    const start = at(corner)
    const next = at(CORNERS[(i + 1) % 4]!)
    if (start.length === 3) {
      ring.push({ id: 'x1', from: start[0]!, to: start[1]! })
      ring.push({ id: 'x2', from: start[1]!, to: start[2]! })
    }
    ring.push({ id: ids[i]!, from: start.at(-1)!, to: next[0]! })
  }
  // Wall 1 is always the one along the top.
  const first = ring.findIndex((wall) => wall.id === 'n')
  return [...ring.slice(first), ...ring.slice(0, first)]
}

const outlines = new Map<string, RoomOutline>()

export function roomOutline(room: ShapedRoom): RoomOutline {
  const { cut, features } = room.shape ?? {}
  const memo = JSON.stringify([room.width, room.length, cut, features])
  const known = outlines.get(memo)
  if (known) return known

  const sides = mainWalls(room).map((wall, i) => ({
    ...wall,
    name: `Wall ${i + 1}`,
    inward: intoRoom(direction(wall.from, wall.to)),
  }))
  let faces: Omit<RoomFace, 'inward' | 'length'>[] = []
  for (const side of sides) {
    const along = direction(side.from, side.to)
    const total = distance(side.from, side.to)
    const features = (room.shape?.features ?? [])
      .filter((feature) => feature.wall === side.id)
      .sort((a, b) => a.from - b.from)
    let reached = 0
    let stretch = 0
    const only = features.length === 1 ? features[0] : undefined
    const plain = (upTo: number) => {
      const place = features.length === 0 ? '' : stretch === 0 ? 'left' : 'right'
      const what = only?.kind === 'chimney' ? 'alcove' : 'part'
      faces.push({
        key: stretch === 0 ? side.id : `${side.id}-${stretch}`,
        wall: side.id,
        name: !place
          ? side.name
          : only
            ? `${side.name}, ${place} ${what}`
            : `${side.name}, part ${stretch + 1}`,
        from: step(side.from, along, reached),
        to: step(side.from, along, upTo),
      })
      stretch++
    }
    for (const feature of features) {
      plain(feature.from)
      const [left, right] = [
        step(side.from, along, feature.from),
        step(side.from, along, feature.from + feature.width),
      ]
      const out = feature.kind === 'chimney' ? feature.depth : -feature.depth
      const [a, b] = [step(left, side.inward, out), step(right, side.inward, out)]
      const kinds = features.filter((one) => one.kind === feature.kind)
      const count = kinds.length > 1 ? ` ${kinds.indexOf(feature) + 1}` : ''
      const name = `${side.name}, ${feature.kind === 'chimney' ? 'chimney breast' : 'alcove'}${count}`
      const key = `${side.id}-${feature.id}`
      faces.push({ key: `${key}-l`, wall: side.id, name: `${name}, left side`, from: left, to: a })
      faces.push({
        key: `${key}-f`,
        wall: side.id,
        name: feature.kind === 'chimney' ? `${name}, front` : `${name}, back`,
        from: a,
        to: b,
      })
      faces.push({
        key: `${key}-r`,
        wall: side.id,
        name: `${name}, right side`,
        from: b,
        to: right,
      })
      reached = feature.from + feature.width
    }
    plain(total)
  }
  faces = tidy(faces)

  const polygon = faces.map((face) => face.from)
  const xs = polygon.map((p) => p[0])
  const zs = polygon.map((p) => p[1])
  const twice = polygon.reduce((sum, p, i) => {
    const q = polygon[(i + 1) % polygon.length]!
    return sum + p[0] * q[1] - q[0] * p[1]
  }, 0)
  const outline: RoomOutline = {
    faces: faces.map((face) => ({
      ...face,
      inward: intoRoom(direction(face.from, face.to)),
      length: distance(face.from, face.to),
    })),
    sides,
    polygon,
    bounds: {
      minX: Math.min(...xs),
      maxX: Math.max(...xs),
      minZ: Math.min(...zs),
      maxZ: Math.max(...zs),
    },
    area: Math.abs(twice) / 2,
  }
  if (outlines.size > 200) outlines.clear()
  outlines.set(memo, outline)
  return outline
}

/** A chimney breast hard in a corner has no wall beside it: its side and the wall it runs along become one. */
function tidy<F extends { from: Point; to: Point }>(faces: F[]): F[] {
  const ring = faces.filter((face) => !same(face.from, face.to))
  for (let i = 0; ring.length > 4 && i < ring.length; i++) {
    const j = (i + 1) % ring.length
    const [one, two] = [ring[i]!, ring[j]!]
    const [a, b] = [direction(one.from, one.to), direction(two.from, two.to)]
    if (Math.abs(a[0] * b[1] - a[1] * b[0]) > EPS) continue
    const keep = distance(one.from, one.to) >= distance(two.from, two.to) ? one : two
    ring[i] = { ...keep, from: one.from, to: two.to }
    ring.splice(j, 1)
    if (same(ring[Math.min(i, ring.length - 1)]!.from, ring[Math.min(i, ring.length - 1)]!.to))
      ring.splice(Math.min(i, ring.length - 1), 1)
    i = -1
  }
  return ring
}

export function insideRoom({ polygon }: Pick<RoomOutline, 'polygon'>, x: number, z: number) {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [a, b] = [polygon[i]!, polygon[j]!]
    if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0])
      inside = !inside
  }
  return inside
}

/** How far from its low wall something this tall has to stand to fit under a slope. */
const standClear = (slope: Slope, top: number, tall: number) =>
  tall <= slope.low ? 0 : (Math.min(1, (tall - slope.low) / (top - slope.low)) || 0) * slope.run

/**
 * Where an upright box of this half size may stand: the nearest place to `at` that is wholly in the room, and
 * for one of a known height, wholly under the ceiling.
 */
export function nearestFit(
  room: ShapedRoom & { height?: number },
  half: { x: number; z: number },
  at: { x: number; z: number },
  tall = 0,
) {
  const outline = roomOutline(room)
  const [w, l] = [room.width / 2, room.length / 2]
  // The furthest its middle may go towards each low wall.
  const [low, high] = [
    { x: Number.NEGATIVE_INFINITY, z: Number.NEGATIVE_INFINITY },
    { x: Number.POSITIVE_INFINITY, z: Number.POSITIVE_INFINITY },
  ]
  for (const slope of room.shape?.slopes ?? []) {
    const off = room.height && tall ? standClear(slope, room.height, tall) : 0
    if (!off) continue
    if (slope.wall === 'n') low.z = off - l + half.z
    if (slope.wall === 's') high.z = l - off - half.z
    if (slope.wall === 'w') low.x = off - w + half.x
    if (slope.wall === 'e') high.x = w - off - half.x
  }
  const fits = (x: number, z: number) =>
    x >= low.x - EPS &&
    x <= high.x + EPS &&
    z >= low.z - EPS &&
    z <= high.z + EPS &&
    insideRoom(outline, x, z) &&
    outline.faces.every(({ from, to }) => {
      const [lowX, highX] = [Math.min(from[0], to[0]), Math.max(from[0], to[0])]
      const [lowZ, highZ] = [Math.min(from[1], to[1]), Math.max(from[1], to[1])]
      return (
        highX <= x - half.x + EPS ||
        lowX >= x + half.x - EPS ||
        highZ <= z - half.z + EPS ||
        lowZ >= z + half.z - EPS
      )
    })
  if (fits(at.x, at.z)) return at
  // The nearest allowed place is always level with a wall or as far under a slope as it goes, one way or both.
  const xs = [
    at.x,
    ...[low.x, high.x].filter(Number.isFinite),
    ...outline.polygon.flatMap((p) => [p[0] - half.x, p[0] + half.x]),
  ]
  const zs = [
    at.z,
    ...[low.z, high.z].filter(Number.isFinite),
    ...outline.polygon.flatMap((p) => [p[1] - half.z, p[1] + half.z]),
  ]
  let best: { x: number; z: number } | null = null
  let least = Number.POSITIVE_INFINITY
  for (const x of new Set(xs))
    for (const z of new Set(zs)) {
      const far = Math.hypot(x - at.x, z - at.z)
      if (far < least && fits(x, z)) {
        best = { x, z }
        least = far
      }
    }
  return best
}

const SMALLEST_WALL = 0.05
const NARROWEST = 0.5

/** What is wrong with a room's shape, in words for the person who typed it; null when it can be built. */
export function shapeProblem(room: ShapedRoom): string | null {
  const { shape, width, length } = room
  if (!shape) return null
  if (shape.cut && (shape.cut.width > width - NARROWEST || shape.cut.length > length - NARROWEST))
    return 'The missing corner is too big for this room.'
  const { sides, faces } = roomOutline(room)
  for (const feature of shape.features ?? []) {
    const side = sides.find((one) => one.id === feature.wall)
    const what = feature.kind === 'chimney' ? 'chimney breast' : 'alcove'
    if (!side) return `The ${what} is on a wall that is no longer there. Choose its wall again.`
    if (feature.from + feature.width > distance(side.from, side.to) + EPS)
      return `The ${what} does not fit on ${side.name}. Make it narrower or move it to the left.`
    const clash = shape.features!.some(
      (other) =>
        other.id !== feature.id &&
        other.wall === feature.wall &&
        other.from < feature.from + feature.width - EPS &&
        feature.from < other.from + other.width - EPS,
    )
    if (clash) return `Two parts of ${side.name} are in the same place. Move one of them.`
  }
  if (faces.some((face) => face.length < SMALLEST_WALL))
    return 'That leaves a sliver of wall less than 5 cm wide. Move it to the corner or further away.'
  // No wall may cross or touch another, and none may leave a gap too narrow to be part of the room.
  for (const [i, one] of faces.entries())
    for (const [j, two] of faces.entries()) {
      if (j <= i + 1 || (i === 0 && j === faces.length - 1)) continue
      const gapX = gap(one.from[0], one.to[0], two.from[0], two.to[0])
      const gapZ = gap(one.from[1], one.to[1], two.from[1], two.to[1])
      if (Math.hypot(gapX, gapZ) < SMALLEST_WALL - EPS)
        return 'Two walls run into each other. Make the chimney breast, alcove or missing corner smaller.'
    }
  return null
}
const gap = (a: number, b: number, c: number, d: number) =>
  Math.max(0, Math.min(c, d) - Math.max(a, b), Math.min(a, b) - Math.max(c, d))

/** The line down the middle of each wall, half a wall outside the clear room, meeting at the corners. */
export function wallLines(room: ShapedRoom, thickness: number) {
  const { faces } = roomOutline(room)
  const corner = (i: number): Point => {
    const [before, after] = [faces.at(i - 1)!, faces[i % faces.length]!]
    const half = thickness / 2
    return [
      after.from[0] - (before.inward[0] + after.inward[0]) * half,
      after.from[1] - (before.inward[1] + after.inward[1]) * half,
    ]
  }
  return faces.map((face, i) => ({ face, start: corner(i), end: corner((i + 1) % faces.length) }))
}
