import { describe, expect, test } from 'bun:test'
import { fittingProblem } from './room-fittings'
import { ceilingAlong, loftProblem } from './room-loft'
import { roomFromScan, ScanError } from './room-scan'
import { type RoomShape, roomOutline, shapeProblem } from './room-shape'
import { scanFromJson } from './scan-file'

// Rooms written the way RoomPlan writes them: turned, off centre and a centimetre or two out.
const TURN = 0.4
const spin = ([x, z]: [number, number]): [number, number] => [
  x * Math.cos(TURN) - z * Math.sin(TURN) + 3,
  x * Math.sin(TURN) + z * Math.cos(TURN) - 1,
]
let seed = 1
const wobble = () => {
  seed = (seed * 16807) % 2147483647
  return (seed / 2147483647 - 0.5) * 0.02
}
type Room = { width: number; length: number; height: number; shape?: RoomShape }

function surface(
  from: [number, number],
  to: [number, number],
  y0: number,
  top: [number, number][],
) {
  const [a, b] = [spin(from), spin(to)]
  const w = Math.hypot(b[0] - a[0], b[1] - a[1])
  const h = Math.max(...top.map(([, y]) => y)) - y0
  const x = [(b[0] - a[0]) / w, 0, (b[1] - a[1]) / w]
  const middle = [(a[0] + b[0]) / 2 + wobble(), y0 + h / 2 - 1.4, (a[1] + b[1]) / 2 + wobble()]
  return {
    dimensions: [w, h, 0],
    transform: [...x, 0, 0, 1, 0, 0, -x[2]!, 0, x[0], 0, ...middle, 1],
    polygonCorners: [
      ...top.map(([t, y]) => [(t - 0.5) * w, y - y0 - h / 2, 0]),
      [w / 2, -h / 2, 0],
      [-w / 2, -h / 2, 0],
    ],
  }
}

function scanOf(room: Room) {
  const walls = roomOutline(room).faces.map(({ from, to }) =>
    surface(
      from,
      to,
      0,
      ceilingAlong(room, from, to).map(({ t, y }) => [t, y]),
    ),
  )
  return { walls, doors: [] as unknown[], windows: [] as unknown[] }
}

const near = (got: number, wanted: number, by = 0.04) =>
  expect(Math.abs(got - wanted)).toBeLessThan(by)
/** The scan may come out a quarter turn round, so sizes are compared whichever way it lies. */
const sizes = (room: Room) => [room.width, room.length].sort((a, b) => a - b)

function read(room: Room) {
  const got = roomFromScan(scanFromJson(scanOf(room)))
  expect(shapeProblem(got.room)).toBeNull()
  expect(loftProblem(got.room)).toBeNull()
  near(roomOutline(got.room).area, roomOutline(room).area, 0.4)
  near(got.room.height, room.height)
  return got
}

describe('a scanned room', () => {
  test('a plain room comes out straight and to size', () => {
    const { room, notes } = read({ width: 4.2, length: 3.1, height: 2.45 })
    near(sizes(room)[0]!, 3.1)
    near(sizes(room)[1]!, 4.2)
    expect(room.shape).toBeUndefined()
    expect(notes).toEqual([])
  })

  test('an L keeps its missing corner', () => {
    const { room, notes } = read({
      width: 5,
      length: 4,
      height: 2.4,
      shape: { cut: { corner: 'ne', width: 2, length: 1.5 } },
    })
    const cut = room.shape!.cut!
    near(Math.max(cut.width, cut.length), 2)
    near(Math.min(cut.width, cut.length), 1.5)
    expect(room.shape!.features).toBeUndefined()
    expect(notes).toEqual([])
  })

  test('a chimney breast and an alcove are told apart', () => {
    const { room, notes } = read({
      width: 5,
      length: 4,
      height: 2.4,
      shape: {
        features: [
          { id: 'a', kind: 'chimney', wall: 'n', from: 1.6, width: 1.4, depth: 0.35 },
          { id: 'b', kind: 'alcove', wall: 'e', from: 1, width: 0.9, depth: 0.4 },
        ],
      },
    })
    expect(notes).toEqual([])
    const { features } = room.shape!
    expect(features!.map(({ kind }) => kind).sort()).toEqual(['alcove', 'chimney'])
    const chimney = features!.find((one) => one.kind === 'chimney')!
    near(chimney.width, 1.4)
    near(chimney.depth, 0.35)
    near(chimney.from, 1.6)
    near(sizes(room)[1]!, 5)
  })

  test('a room with two corners missing keeps both', () => {
    const { room, notes } = read({
      width: 6,
      length: 4,
      height: 2.4,
      shape: {
        cut: { corner: 'ne', width: 2, length: 1.5 },
        features: [{ id: 'a', kind: 'chimney', wall: 's', from: 4, width: 2, depth: 1 }],
      },
    })
    expect(room.shape!.cut).toBeDefined()
    expect(room.shape!.features).toHaveLength(1)
    expect(notes).toEqual([])
  })

  test('a loft with one slope', () => {
    const { room, notes } = read({
      width: 5,
      length: 4,
      height: 2.4,
      shape: { slopes: [{ wall: 'n', low: 1, run: 1.8 }] },
    })
    expect(notes).toEqual([])
    expect(room.shape!.slopes).toHaveLength(1)
    near(room.shape!.slopes![0]!.low, 1, 0.1)
    near(room.shape!.slopes![0]!.run, 1.8, 0.15)
  })

  test('a pointed loft with no low walls', () => {
    const { room } = read({
      width: 5,
      length: 4,
      height: 2.6,
      shape: {
        slopes: [
          { wall: 'e', low: 0.8, run: 2.5 },
          { wall: 'w', low: 0.8, run: 2.5 },
        ],
      },
    })
    expect(room.shape!.slopes).toHaveLength(2)
    for (const slope of room.shape!.slopes!) near(slope.low, 0.8, 0.12)
  })

  test('doors and windows go in their walls', () => {
    const plain = { width: 4.2, length: 3.1, height: 2.45 }
    const scan = scanOf(plain)
    const [first, second] = roomOutline(plain).faces
    const on = (face: typeof first, from: number, width: number, sill: number, height: number) => {
      const at = (u: number): [number, number] => [
        face!.from[0] + ((face!.to[0] - face!.from[0]) * u) / face!.length,
        face!.from[1] + ((face!.to[1] - face!.from[1]) * u) / face!.length,
      ]
      return surface(at(from), at(from + width), sill, [
        [0, sill + height],
        [1, sill + height],
      ])
    }
    scan.windows.push(on(first, 1.2, 1.4, 0.9, 1.1))
    scan.doors.push(on(second, 0.1, 0.8, 0, 2))
    const { room, fittings } = roomFromScan(scanFromJson(scan))
    expect(fittingProblem(room, fittings)).toBeNull()
    const [door, window] = [
      fittings.find((one) => one.kind === 'door')!,
      fittings.find((one) => one.kind === 'window')!,
    ]
    near(window.from, 1.2)
    near(window.width, 1.4)
    near(window.sill, 0.9)
    near(door.from, 0.1)
    expect(door.sill).toBe(0)
    expect(door.face).not.toBe(window.face)
  })

  test('two rooms in one scan, and files that are not scans, are refused in plain words', () => {
    const one = scanOf({ width: 4, length: 3, height: 2.4 })
    const two = scanOf({ width: 3, length: 3, height: 2.4 })
    for (const wall of two.walls) wall.transform[12]! += 8
    expect(() => roomFromScan(scanFromJson({ walls: [...one.walls, ...two.walls] }))).toThrow(
      ScanError,
    )
    for (const other of [null, [], {}, { walls: 'none' }, { walls: [{ dimensions: [1] }] }])
      expect(() => roomFromScan(scanFromJson(other))).toThrow(ScanError)
  })
})
