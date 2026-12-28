import { describe, expect, test } from 'bun:test'
import { nearestFit, roomOutline, type ShapedRoom, shapeProblem, wallLines } from './room-shape'

const box: ShapedRoom = { width: 4, length: 5 }
const chimney = { id: 'c1', kind: 'chimney', wall: 'n', from: 1.2, width: 1.6, depth: 0.4 } as const
const names = (room: ShapedRoom) => roomOutline(room).faces.map((face) => face.name)

describe('the outline of a room', () => {
  test('a plain room has four walls, clockwise from the top', () => {
    const { faces, area } = roomOutline(box)
    expect(faces.map((f) => [f.key, f.name, f.length])).toEqual([
      ['n', 'Wall 1', 4],
      ['e', 'Wall 2', 5],
      ['s', 'Wall 3', 4],
      ['w', 'Wall 4', 5],
    ])
    expect(faces[0]).toMatchObject({ from: [-2, -2.5], to: [2, -2.5], inward: [0, 1] })
    expect(area).toBeCloseTo(20)
  })

  test('a chimney breast makes five faces of one wall', () => {
    const room = { ...box, shape: { features: [chimney] } }
    expect(names(room).slice(0, 5)).toEqual([
      'Wall 1, left alcove',
      'Wall 1, chimney breast, left side',
      'Wall 1, chimney breast, front',
      'Wall 1, chimney breast, right side',
      'Wall 1, right alcove',
    ])
    const { faces, area } = roomOutline(room)
    expect(faces.slice(0, 5).map((f) => +f.length.toFixed(3))).toEqual([1.2, 0.4, 1.6, 0.4, 1.2])
    expect(faces[1]!.inward).toEqual([-1, 0])
    expect(faces[2]!.inward).toEqual([0, 1])
    expect(area).toBeCloseTo(20 - 0.64)
  })

  test('a chimney breast in a corner joins the wall beside it', () => {
    const room = { ...box, shape: { features: [{ ...chimney, from: 0 }] } }
    const { faces } = roomOutline(room)
    expect(faces).toHaveLength(6)
    expect(faces.find((f) => f.key === 'w')!.length).toBeCloseTo(4.6)
    const right = { ...box, shape: { features: [{ ...chimney, from: 2.4 }] } }
    expect(roomOutline(right).faces.find((f) => f.key === 'e')!.length).toBeCloseTo(4.6)
  })

  test('an alcove goes back past the wall', () => {
    const room = { ...box, shape: { features: [{ ...chimney, kind: 'alcove' as const }] } }
    const { area, bounds } = roomOutline(room)
    expect(area).toBeCloseTo(20.64)
    expect(bounds.minZ).toBeCloseTo(-2.9)
  })

  for (const corner of ['nw', 'ne', 'se', 'sw'] as const)
    test(`an L with its ${corner} corner missing`, () => {
      const room = { ...box, shape: { cut: { corner, width: 1.5, length: 2 } } }
      const { faces, sides, area, polygon } = roomOutline(room)
      expect(sides.map((s) => s.name)).toEqual([
        'Wall 1',
        'Wall 2',
        'Wall 3',
        'Wall 4',
        'Wall 5',
        'Wall 6',
      ])
      expect(area).toBeCloseTo(17)
      faces.forEach((face, i) => expect(face.to).toEqual(polygon[(i + 1) % 6]!))
      const lengths = Object.fromEntries(faces.map((f) => [f.key, f.length]))
      expect(lengths[corner[0]!]! + lengths[corner[1]!]!).toBeCloseTo(9 - 3.5)
    })
})

describe('the wall lines', () => {
  test('sit half a wall outside, round inside and outside corners alike', () => {
    const lines = wallLines({ ...box, shape: { features: [chimney] } }, 0.1)
    const at = (key: string) => lines.find((line) => line.face.key === key)!
    expect(at('n').start).toEqual([-2.05, -2.55])
    expect(at('n').end[0]).toBeCloseTo(-0.75)
    expect(at('n-c1-f').start[0]).toBeCloseTo(-0.75)
    expect(at('n-c1-f').start[1]).toBeCloseTo(-2.15)
    lines.forEach((line, i) => expect(line.end).toEqual(lines[(i + 1) % lines.length]!.start))
  })
})

describe('keeping furniture in the room', () => {
  const room = {
    ...box,
    shape: { features: [chimney], cut: { corner: 'se', width: 1.5, length: 2 } as const },
  }
  const half = { x: 0.5, z: 0.3 }
  test('what fits stays where it is', () => {
    expect(nearestFit(room, half, { x: 0, z: 0 })).toEqual({ x: 0, z: 0 })
  })
  test('it is pushed off the chimney breast the shortest way', () => {
    const put = nearestFit(room, half, { x: 0, z: -2 })!
    expect(put.x).toBeCloseTo(0)
    expect(put.z).toBeCloseTo(-1.8)
  })
  test('it may stand in an alcove beside the chimney breast', () => {
    expect(nearestFit(room, { x: 0.5, z: 0.15 }, { x: -1.4, z: -2.3 })).toEqual({
      x: -1.4,
      z: -2.3,
    })
  })
  test('it comes out of the missing corner', () => {
    const put = nearestFit(room, half, { x: 1.5, z: 1 })!
    expect(put).toEqual({ x: 1.5, z: 0.2 })
  })
  test('what cannot fit anywhere has no place', () => {
    expect(nearestFit(room, { x: 3, z: 3 }, { x: 0, z: 0 })).toBeNull()
  })
})

describe('shapes that cannot be built', () => {
  const problem = (shape: ShapedRoom['shape']) => shapeProblem({ ...box, shape })
  test('good ones pass', () => {
    expect(problem(undefined)).toBeNull()
    expect(problem({ features: [chimney] })).toBeNull()
    expect(problem({ features: [{ ...chimney, from: 0 }] })).toBeNull()
    expect(problem({ features: [{ ...chimney, from: 2.4 }] })).toBeNull()
    expect(problem({ features: [chimney, { ...chimney, id: 'c2', wall: 's' }] })).toBeNull()
  })
  test('too wide, overlapping, slivers, crossing walls and lost walls say so', () => {
    expect(problem({ features: [{ ...chimney, from: 3 }] })).toContain('does not fit on Wall 1')
    expect(problem({ features: [chimney, { ...chimney, id: 'c2', from: 2 }] })).toContain(
      'same place',
    )
    expect(problem({ features: [{ ...chimney, from: 0.02 }] })).toContain('sliver')
    expect(problem({ features: [{ ...chimney, depth: 5 }] })).toContain('run into each other')
    expect(problem({ features: [{ ...chimney, wall: 'x1' }] })).toContain('no longer there')
    expect(problem({ cut: { corner: 'ne', width: 3.8, length: 1 } })).toContain('too big')
  })
})
