// Turns a room scanned with an iPhone into a room the studio can build. Scanning apps built on Apple's
// RoomPlan describe a room as flat walls, doors, windows and a floor; the reader in `scan-file` hands those
// over in metres, y up. The studio's rooms have square corners, so the scan is turned straight, squared off
// and written as a box with a corner cut out, chimney breasts and alcoves, and up to two sloping ceilings.

import { type Fitting, fittingProblem, MAX_FITTINGS } from './room-fittings'
import { ceilingAt, headroomOver, loftProblem } from './room-loft'
import {
  type Corner,
  type Feature,
  insideRoom,
  MAX_FEATURES,
  type Point,
  type RoomFace,
  type RoomShape,
  roomOutline,
  type ShapedRoom,
  type Slope,
  type SlopeWall,
  shapeProblem,
} from './room-shape'

/** A flat upright piece of the scan: its line on the plan, and its top edge as metres along that line. */
export type ScanWall = { from: Point; to: Point; bottom: number; top: [number, number][] }
export type ScanFitting = {
  kind: Fitting['kind']
  at: Point
  along: Point
  width: number
  height: number
  bottom: number
}
export type Scan = { walls: ScanWall[]; fittings: ScanFitting[]; floor?: Point[] }
export type ScannedRoom = {
  room: ShapedRoom & { height: number }
  fittings: Fitting[]
  /** What was changed or left out, in words for the customer. */
  notes: string[]
}

/** A scan that cannot become a room, with the reason in words for the customer. */
export class ScanError extends Error {}

const NEAR = 0.08
const cm = (value: number) => Math.round(value * 100) / 100
const lengthOf = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1])
const offLine = (p: Point, a: Point, b: Point) => {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]]
  const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)
  const k = Math.min(1, Math.max(0, t))
  return Math.hypot(p[0] - a[0] - dx * k, p[1] - a[1] - dz * k)
}
const areaOf = (ring: Point[]) =>
  Math.abs(
    ring.reduce((sum, p, i) => {
      const q = ring[(i + 1) % ring.length]!
      return sum + p[0] * q[1] - q[0] * p[1]
    }, 0),
  ) / 2

const inside = (polygon: Point[], [x, z]: Point) => insideRoom({ polygon }, x, z)

type Line = Pick<ScanWall, 'from' | 'to'>

/** The walls without those that stick out and end in the open, unless the scan has a gap in it. */
function closed(walls: Line[]) {
  const kept = new Set(walls.keys())
  for (let changed = true; changed; ) {
    changed = false
    for (const i of kept) {
      const meets = (end: Point) =>
        [...kept].some(
          (j) =>
            j !== i && Math.min(lengthOf(end, walls[j]!.from), lengthOf(end, walls[j]!.to)) < 0.35,
        )
      if (meets(walls[i]!.from) && meets(walls[i]!.to)) continue
      kept.delete(i)
      changed = true
    }
  }
  return kept.size > 2 ? kept : new Set(walls.keys())
}

/** Goes round the walls from end to nearest end. Walls left over are inside the room or part of another. */
export function ringOf(walls: Line[]) {
  const usable = closed(walls)
  const first = [...usable].reduce((best, i) =>
    lengthOf(walls[i]!.from, walls[i]!.to) > lengthOf(walls[best]!.from, walls[best]!.to)
      ? i
      : best,
  )
  const order = [{ i: first, from: walls[first]!.from, to: walls[first]!.to }]
  const left = new Set(usable)
  left.delete(first)
  for (;;) {
    const end = order.at(-1)!.to
    let next: { i: number; from: Point; to: Point; gap: number } | undefined
    for (const i of left) {
      const { from, to } = walls[i]!
      for (const [a, b] of [
        [from, to],
        [to, from],
      ] as const) {
        const gap = lengthOf(end, a)
        if (!next || gap < next.gap) next = { i, from: a, to: b, gap }
      }
    }
    // Back at the start, or nothing left within reach.
    if (!next || next.gap > 1.5 || (order.length > 2 && lengthOf(end, order[0]!.from) <= next.gap))
      break
    order.push(next)
    left.delete(next.i)
  }
  const ring = order.flatMap((one, i) => {
    const after = order[(i + 1) % order.length]!
    // Where two walls cross or nearly touch, the corner is where their lines meet.
    return corner(one, after) ?? [one.to, after.from]
  })
  return {
    ring,
    order: order.map(({ i }) => i),
    left: [...walls.keys()].filter((i) => !order.some((one) => one.i === i)),
  }
}

function corner(one: { from: Point; to: Point }, two: { from: Point; to: Point }): Point[] | null {
  if (lengthOf(one.to, two.from) > 0.4) return null
  const [a, b] = [
    [one.to[0] - one.from[0], one.to[1] - one.from[1]],
    [two.to[0] - two.from[0], two.to[1] - two.from[1]],
  ] as [Point, Point]
  const cross = a[0] * b[1] - a[1] * b[0]
  if (Math.abs(cross) < 0.2 * Math.hypot(...a) * Math.hypot(...b)) return null
  const t = ((two.from[0] - one.from[0]) * b[1] - (two.from[1] - one.from[1]) * b[0]) / cross
  const at: Point = [one.from[0] + a[0] * t, one.from[1] + a[1] * t]
  return lengthOf(at, one.to) < 0.5 ? [at] : null
}

/** The turn that lines most of the walls up with the page. */
function straighten(ring: Point[]) {
  let [c, s] = [0, 0]
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length]!
    const angle = Math.atan2(q[1] - p[1], q[0] - p[0]) * 4
    const weight = lengthOf(p, q) ** 2
    c += Math.cos(angle) * weight
    s += Math.sin(angle) * weight
  })
  const turn = -Math.atan2(s, c) / 4
  return ([x, z]: Point): Point => [
    x * Math.cos(turn) - z * Math.sin(turn),
    x * Math.sin(turn) + z * Math.cos(turn),
  ]
}

/** The lines the straight walls run along, with those a few centimetres apart made one. */
function linesOf(ring: Point[], axis: 0 | 1) {
  const spots = ring.flatMap((p, i) => {
    const q = ring[(i + 1) % ring.length]!
    const [across, along] = [Math.abs(q[axis] - p[axis]), Math.abs(q[1 - axis]! - p[1 - axis]!)]
    if (across <= along * 0.2) return [{ at: (p[axis] + q[axis]) / 2, weight: along }]
    // The ends of a wall at an angle count a little, so that it can be squared off between them.
    return across <= along * 5 ? [p, q].map((end) => ({ at: end[axis], weight: 1e-3 })) : []
  })
  spots.sort((a, b) => a.at - b.at)
  const groups: { at: number; weight: number }[] = []
  for (const spot of spots) {
    const last = groups.at(-1)
    if (last && spot.at - last.at < NEAR) {
      const weight = last.weight + spot.weight
      last.at = (last.at * last.weight + spot.at * spot.weight) / weight
      last.weight = weight
    } else groups.push({ ...spot })
  }
  return groups.map(({ at }) => at)
}

type Box = { x0: number; x1: number; z0: number; z1: number }
type Bite = Box

/** The outline as squares of a grid, true where the room is. */
function gridOf(ring: Point[]) {
  const [xs, zs] = [linesOf(ring, 0), linesOf(ring, 1)]
  const cells = zs.slice(1).map((z1, j) =>
    xs.slice(1).map((x1, i) => {
      let hits = 0
      for (let a = 0; a < 12; a++)
        for (let b = 0; b < 12; b++) {
          const at: Point = [
            xs[i]! + ((x1 - xs[i]!) * (a + 0.5)) / 12,
            zs[j]! + ((z1 - zs[j]!) * (b + 0.5)) / 12,
          ]
          if (inside(ring, at)) hits++
        }
      return hits >= 72
    }),
  )
  return { xs, zs, cells }
}

/** The largest empty rectangle touching the edge of the box, taking squares that are not yet accounted for. */
function largestBite(empty: boolean[][], xs: number[], zs: number[]) {
  const [w, h] = [empty[0]!.length, empty.length]
  let best: { i0: number; i1: number; j0: number; j1: number; area: number } | null = null
  for (let i0 = 0; i0 < w; i0++)
    for (let i1 = i0 + 1; i1 <= w; i1++)
      for (let j0 = 0; j0 < h; j0++)
        for (let j1 = j0 + 1; j1 <= h; j1++) {
          if (i0 > 0 && i1 < w && j0 > 0 && j1 < h) continue
          const area = (xs[i1]! - xs[i0]!) * (zs[j1]! - zs[j0]!)
          if (best && area <= best.area) continue
          let all = true
          for (let j = j0; all && j < j1; j++)
            for (let i = i0; i < i1; i++) if (!empty[j]![i]) all = false
          if (all) best = { i0, i1, j0, j1, area }
        }
  return best
}

/** The plan as the studio stores it. */
function shapeOf(ring: Point[]) {
  let { xs, zs, cells } = gridOf(ring)
  if (xs.length < 2 || zs.length < 2 || !cells.some((row) => row.some(Boolean)))
    throw new ScanError(
      'The walls in this scan do not close into a room. Scan it again, going all the way round.',
    )
  const alcoves: { wall: SlopeWall; box: Box }[] = []
  const crop = () => {
    while (!cells[0]!.some(Boolean)) [cells, zs] = [cells.slice(1), zs.slice(1)]
    while (!cells.at(-1)!.some(Boolean)) [cells, zs] = [cells.slice(0, -1), zs.slice(0, -1)]
    while (!cells.some((row) => row[0]))
      [cells, xs] = [cells.map((row) => row.slice(1)), xs.slice(1)]
    while (!cells.some((row) => row.at(-1)))
      [cells, xs] = [cells.map((row) => row.slice(0, -1)), xs.slice(0, -1)]
  }
  crop()
  // A shallow strip that only part of a wall reaches into is an alcove, not the size of the room.
  for (const wall of ['n', 'e', 's', 'w'] as const) {
    const level = wall === 'n' || wall === 's'
    const [lines, across] = level ? [zs, xs] : [xs, zs]
    if (lines.length < 3) continue
    const start = wall === 'n' || wall === 'w'
    const k = start ? 0 : lines.length - 2
    const strip = level ? cells[k]! : cells.map((row) => row[k]!)
    const depth = lines[k + 1]! - lines[k]!
    const reached = strip.reduce((sum, on, i) => sum + (on ? across[i + 1]! - across[i]! : 0), 0)
    if (depth > 1.2 || reached > 0.5 * (across.at(-1)! - across[0]!)) continue
    for (let i = 0; i < strip.length; i++) {
      if (!strip[i]) continue
      const from = i
      while (strip[i + 1]) i++
      const [a, b] = [across[from]!, across[i + 1]!]
      alcoves.push({
        wall,
        box: level
          ? { x0: a, x1: b, z0: lines[k]!, z1: lines[k + 1]! }
          : { z0: a, z1: b, x0: lines[k]!, x1: lines[k + 1]! },
      })
    }
    if (level) {
      cells = start ? cells.slice(1) : cells.slice(0, -1)
      zs = start ? zs.slice(1) : zs.slice(0, -1)
    } else {
      cells = cells.map((row) => (start ? row.slice(1) : row.slice(0, -1)))
      xs = start ? xs.slice(1) : xs.slice(0, -1)
    }
  }
  const box = { x0: xs[0]!, x1: xs.at(-1)!, z0: zs[0]!, z1: zs.at(-1)! }
  const empty = cells.map((row) => row.map((on) => !on))
  const bites: Bite[] = []
  for (let bite = largestBite(empty, xs, zs); bite; bite = largestBite(empty, xs, zs)) {
    for (let j = bite.j0; j < bite.j1; j++)
      for (let i = bite.i0; i < bite.i1; i++) empty[j]![i] = false
    bites.push({ x0: xs[bite.i0]!, x1: xs[bite.i1]!, z0: zs[bite.j0]!, z1: zs[bite.j1]! })
  }
  return { box, bites, alcoves }
}

/** Fits the ceiling: flat, or coming down to one wall, or to two facing walls. */
function ceilingOf(
  plan: ShapedRoom,
  tops: { at: Point; y: number }[],
  peak: number,
  notes: string[],
) {
  const sorted = tops.map(({ y }) => y).sort((a, b) => a - b)
  const middle = sorted[Math.floor(sorted.length / 2)]!
  const miss = (height: number, slopes: Slope[]) =>
    tops.reduce(
      (sum, { at, y }) => sum + Math.abs(ceilingAt({ ...plan, height, shape: { slopes } }, at) - y),
      0,
    ) / tops.length
  const flat = miss(middle, [])
  if (flat < 0.1) return { height: cm(middle), slopes: [] }
  const height = cm(peak)
  const depth = (wall: SlopeWall) => (wall === 'n' || wall === 's' ? plan.length : plan.width)
  const fit = (wall: SlopeWall, others: Slope[]) => {
    let best = { slope: { wall, low: 0, run: 1 } as Slope, off: Number.POSITIVE_INFINITY }
    const most = depth(wall) - others.reduce((sum, one) => sum + one.run, 0)
    const look = (lows: number[], runs: number[]) => {
      for (const low of lows)
        for (const run of runs) {
          if (low < 0 || low > height - 0.2 || run < 0.3 || run > most + 1e-6) continue
          const slope = { wall, low: cm(low), run: Math.min(cm(run), most) }
          const off = miss(height, [...others, slope])
          if (off < best.off - 1e-9) best = { slope, off }
        }
    }
    const steps = (from: number, to: number, by: number) =>
      Array.from({ length: Math.floor((to - from) / by + 1e-6) + 1 }, (_, i) => from + i * by)
    look(steps(0, height, 0.15), [...steps(0.3, most, 0.15), most])
    const { low, run } = best.slope
    look(steps(low - 0.14, low + 0.14, 0.02), [...steps(run - 0.14, run + 0.14, 0.02), most])
    return best
  }
  let found = { slopes: [] as Slope[], off: Math.min(flat, miss(height, [])) }
  for (const [one, two] of [
    ['n', 's'],
    ['e', 'w'],
  ] as const) {
    for (const wall of [one, two]) {
      const { slope, off } = fit(wall, [])
      if (off < found.off * 0.75) found = { slopes: [slope], off }
    }
    // Two slopes share the room, so each is fitted again beside the other until they settle.
    let pair: Slope[] = [one, two].map((wall) => ({
      wall,
      low: height - 0.25,
      run: depth(wall) / 2,
    }))
    let off = Number.POSITIVE_INFINITY
    for (let turn = 0; turn < 6; turn++) {
      const best = fit(turn % 2 ? two : one, [pair[turn % 2 ? 0 : 1]!])
      pair = turn % 2 ? [pair[0]!, best.slope] : [best.slope, pair[1]!]
      off = best.off
    }
    if (off < found.off * 0.75 && pair.every((slope) => Number.isFinite(slope.run)))
      found = { slopes: pair, off }
  }
  if (found.off > 0.12)
    notes.push(
      'The ceiling is more complicated than the studio can draw. Check its height and slopes.',
    )
  return { height: found.slopes.length ? height : cm(middle), slopes: found.slopes }
}

export function roomFromScan(scan: Scan): ScannedRoom {
  if (scan.walls.length < 3)
    throw new ScanError(
      'There are no walls marked in this file. Use an app that makes a room plan, and save the scan as USDZ or JSON.',
    )
  const notes: string[] = []
  const { ring: walked, left } = ringOf(scan.walls)
  const raw = scan.floor ?? walked
  // A stub inside the room can be left out; a longer wall in there parts it from another room.
  const stray = { inside: 0, outside: 0 }
  for (const i of left) {
    const { from, to } = scan.walls[i]!
    const middle: Point = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]
    if (raw.some((p, k) => offLine(middle, p, raw[(k + 1) % raw.length]!) < 0.3)) continue
    stray[inside(raw, middle) ? 'inside' : 'outside'] += lengthOf(from, to)
  }
  if (stray.inside > 1.5 || stray.outside > 3)
    throw new ScanError(
      'This scan has more than one room in it. Scan and import one room at a time.',
    )
  if (stray.inside) notes.push('A short wall standing inside the room was left out.')
  const size = areaOf(raw)
  if (size < 0.5 || size > 400)
    throw new ScanError(
      'The size of this room does not look right. Scan it again and save it in metres.',
    )

  const turn = straighten(raw)
  const ring = raw.map(turn)
  const { box, bites, alcoves } = shapeOf(ring)
  const [width, length] = [cm(box.x1 - box.x0), cm(box.z1 - box.z0)]
  const [midX, midZ] = [(box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2]
  const place = (p: Point): Point => {
    const [x, z] = turn(p)
    return [x - midX, z - midZ]
  }

  // The biggest missing corner is the cut of an L; every other piece stands forward from a wall.
  const touches = (bite: Bite) => ({
    n: bite.z0 === box.z0,
    s: bite.z1 === box.z1,
    w: bite.x0 === box.x0,
    e: bite.x1 === box.x1,
  })
  const shape: RoomShape = {}
  const cornerOf = (bite: Bite): Corner | null => {
    const at = touches(bite)
    if ((at.n && at.s) || (at.e && at.w)) return null
    return at.n && at.w
      ? 'nw'
      : at.n && at.e
        ? 'ne'
        : at.s && at.e
          ? 'se'
          : at.s && at.w
            ? 'sw'
            : null
  }
  const cut = bites.find((bite) => cornerOf(bite))
  if (cut)
    shape.cut = {
      corner: cornerOf(cut)!,
      width: cm(cut.x1 - cut.x0),
      length: cm(cut.z1 - cut.z0),
    }
  const features: Feature[] = []
  let dropped = 0
  const add = (kind: Feature['kind'], piece: Box, walls: readonly Feature['wall'][]) => {
    const { sides } = roomOutline({ width, length, shape: { cut: shape.cut } })
    for (const wall of walls) {
      const side = sides.find((one) => one.id === wall)
      if (!side || features.length >= MAX_FEATURES) continue
      const run = lengthOf(side.from, side.to)
      const along: Point = [(side.to[0] - side.from[0]) / run, (side.to[1] - side.from[1]) / run]
      const spots = (
        [
          [piece.x0, piece.z0],
          [piece.x1, piece.z1],
        ] as Point[]
      ).map(([x, z]) => {
        const [dx, dz] = [x - midX - side.from[0], z - midZ - side.from[1]]
        return { u: dx * along[0] + dz * along[1], d: dx * side.inward[0] + dz * side.inward[1] }
      })
      const [u0, u1] = spots.map(({ u }) => u).sort((a, b) => a - b) as [number, number]
      const [d0, d1] = spots.map(({ d }) => d).sort((a, b) => a - b) as [number, number]
      // It has to stand on this wall, all of it.
      if (Math.abs(kind === 'chimney' ? d0 : d1) > 0.02 || u0 < -0.02 || u1 > run + 0.02) continue
      const near = (u: number) => (u < 0.02 ? 0 : u > run - 0.02 ? run : cm(u))
      const from = near(u0)
      const feature = {
        id: `s${features.length + 1}`,
        kind,
        wall,
        from,
        width: near(u1) - from,
        depth: cm(d1 - d0),
      }
      const next = [...features, feature]
      if (shapeProblem({ width, length, shape: { cut: shape.cut, features: next } })) continue
      features.push(feature)
      return
    }
    dropped++
  }
  for (const { wall, box: piece } of alcoves) add('alcove', piece, [wall])
  for (const bite of bites) {
    if (bite === cut) continue
    const at = touches(bite)
    const level = bite.x1 - bite.x0 >= bite.z1 - bite.z0
    const order = level
      ? (['n', 's', 'x1', 'x2', 'e', 'w'] as const)
      : (['e', 'w', 'x1', 'x2', 'n', 's'] as const)
    add(
      'chimney',
      bite,
      order.filter((wall) => wall === 'x1' || wall === 'x2' || at[wall]),
    )
  }
  if (features.length) shape.features = features
  const plan: ShapedRoom = { width, length, shape }
  const outline = roomOutline(plan)
  if (dropped || Math.abs(outline.area - size) > size * 0.06)
    notes.push('The outline was simplified. Check the plan against your room.')
  else if (
    ring.some((p, i) => {
      const q = ring[(i + 1) % ring.length]!
      const [x, z] = [Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])]
      return Math.min(x, z) > 0.2 * Math.max(x, z) && Math.min(x, z) > 0.15
    })
  )
    notes.push('A wall at an angle was squared off, because rooms here have square corners.')

  // Every wall says how high the ceiling is along its own top.
  const ground = Math.min(...scan.walls.map((wall) => wall.bottom))
  const tops = scan.walls.flatMap((wall) => {
    const run = lengthOf(wall.from, wall.to)
    const count = Math.max(2, Math.ceil(run / 0.2))
    return Array.from({ length: count }, (_, i) => {
      const t = (i + 0.5) / count
      const at: Point = [
        wall.from[0] + (wall.to[0] - wall.from[0]) * t,
        wall.from[1] + (wall.to[1] - wall.from[1]) * t,
      ]
      return { at: place(at), y: topAt(wall.top, t * run) - ground }
    })
  })
  const { height, slopes } = ceilingOf(
    plan,
    tops,
    Math.max(...scan.walls.flatMap((wall) => wall.top.map(([, y]) => y))) - ground,
    notes,
  )
  if (height < 2 || height > 6 || width < 1 || length < 1)
    throw new ScanError(
      'The height or width of this room does not look right. Scan it again and save it in metres.',
    )
  let room: ScannedRoom['room'] = { width, length, height, shape }
  if (slopes.length) {
    const sloped = { ...room, shape: { ...shape, slopes } }
    if (loftProblem(sloped))
      notes.push('The sloping ceiling could not be matched. Add it inside the room.')
    else room = sloped
  }
  if (!room.shape || !Object.keys(room.shape).length) room = { width, length, height }

  const fittings = fittingsOn(room, outline.faces, scan.fittings, place, turn, ground, notes)
  return { room, fittings, notes }
}

function topAt(top: [number, number][], u: number) {
  const next = top.findIndex(([x]) => x >= u)
  if (next === 0) return top[0]![1]
  if (next < 0) return top.at(-1)![1]
  const [a, b] = [top[next - 1]!, top[next]!]
  return a[1] + ((b[1] - a[1]) * (u - a[0])) / (b[0] - a[0] || 1)
}

const EDGE = 0.05

function fittingsOn(
  room: ScannedRoom['room'],
  faces: RoomFace[],
  scanned: ScanFitting[],
  place: (p: Point) => Point,
  turn: (p: Point) => Point,
  ground: number,
  notes: string[],
) {
  const fittings: Fitting[] = []
  let lost = 0
  for (const one of scanned) {
    const at = place(one.at)
    const along = turn(one.along)
    const near = faces
      .map((face) => {
        const way: Point = [
          (face.to[0] - face.from[0]) / face.length,
          (face.to[1] - face.from[1]) / face.length,
        ]
        const [dx, dz] = [at[0] - face.from[0], at[1] - face.from[1]]
        const u = dx * way[0] + dz * way[1]
        const off = Math.hypot(
          u - Math.min(face.length, Math.max(0, u)),
          dx * face.inward[0] + dz * face.inward[1],
        )
        // A wall facing the wrong way is only for what stood in a wall at an angle.
        const askew = 1 - Math.abs(way[0] * along[0] + way[1] * along[1])
        // Better a little further along than squeezed on to a wall too short for it.
        const squeezed = Math.max(0, one.width + EDGE * 2 - face.length)
        return { face, u, off: off + askew + squeezed * 2 }
      })
      .filter(({ face }) => face.length > 0.4 + EDGE * 2)
      .sort((a, b) => a.off - b.off)[0]
    if (!near || near.off > 1 || fittings.length >= MAX_FITTINGS) {
      lost++
      continue
    }
    const { face, u } = near
    const width = Math.min(cm(one.width), cm(face.length - EDGE * 2))
    const from = cm(Math.min(face.length - EDGE - width, Math.max(EDGE, u - width / 2)))
    const low = one.bottom - ground
    const sill = one.kind === 'window' || low > 0.3 ? Math.max(0, cm(low)) : 0
    const top = headroomOver(room, face.from, face.to, from, from + width) - EDGE
    const height = Math.min(cm(one.height), cm(top - sill))
    const fitting: Fitting = { kind: one.kind, face: face.key, from, width, height, sill }
    if (fittingProblem(room, [...fittings, fitting])) lost++
    else fittings.push(fitting)
  }
  if (lost)
    notes.push(
      `${lost === 1 ? 'A door or window' : `${lost} doors or windows`} did not fit and ${lost === 1 ? 'was' : 'were'} left out. Add ${lost === 1 ? 'it' : 'them'} inside the room.`,
    )
  return fittings
}
