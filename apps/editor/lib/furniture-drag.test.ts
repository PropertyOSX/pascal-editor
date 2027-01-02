import { describe, expect, test } from 'bun:test'
import {
  dragFurniture,
  floorPoint,
  goesOnTop,
  inTheWay,
  overlap,
  type Standing,
} from './furniture-drag'
import { roomFillDistance } from './property-rooms'

const room = { width: 4, length: 5, height: 2.4 }
const sofa = { width: 2, depth: 1, height: 0.8 }

describe('where a piece goes', () => {
  test('it follows the pointer in the open', () => {
    expect(dragFurniture(room, sofa, 0, { x: 0.3, z: -0.4 })).toEqual({ x: 0.3, z: -0.4 })
  })
  test('it never leaves the room', () => {
    const at = dragFurniture(room, sofa, 0, { x: 90, z: -90 })
    expect(at.x).toBeCloseTo(0.98)
    expect(at.z).toBeCloseTo(-1.98)
  })
  test('near a wall it goes flat against it, and a little further off it does not', () => {
    expect(dragFurniture(room, sofa, 0, { x: 0, z: -1.9 }).z).toBeCloseTo(-1.98)
    expect(dragFurniture(room, sofa, 0, { x: 0, z: -1.8 }).z).toBeCloseTo(-1.8)
  })
  test('in an L-shaped room it stays out of the missing corner and catches on its walls', () => {
    const shaped = { ...room, shape: { cut: { corner: 'ne', width: 2, length: 2 } } } as never
    const at = dragFurniture(shaped, { width: 0.5, depth: 0.5, height: 1 }, 0, { x: 1.9, z: -2.4 })
    expect(at.x < 0 || at.z > -0.5).toBe(true)
  })
})

describe('the floor the pointer asks for', () => {
  const from = { x: 0, z: 8 }
  test('is where it meets the floor when that is in the room', () => {
    expect(floorPoint(room, from, { x: 0, z: -1 }, { x: 0, z: 1 })).toEqual({ x: 0, z: 1 })
  })
  test('is the foot of the wall when it points at the wall or over it', () => {
    for (const floor of [{ x: 0, z: -40 }, null])
      expect(floorPoint(room, from, { x: 0, z: -1 }, floor).z).toBeCloseTo(-2.5)
  })
  test('stays on the near side when it points short of the room', () => {
    expect(floorPoint(room, from, { x: 0, z: -1 }, { x: 0, z: 4 })).toEqual({ x: 0, z: 4 })
  })
  test('comes to the side it passes', () => {
    expect(floorPoint(room, from, { x: 1, z: -1 }, null).x).toBeGreaterThan(2)
  })
})

describe('what is in the way', () => {
  const at = (x: number, z: number, more: Partial<Standing> = {}): Standing => ({
    x,
    z,
    width: 1,
    depth: 1,
    height: 1,
    spin: 0,
    base: 0,
    ...more,
  })
  test('pieces side by side are not, pieces on each other are', () => {
    expect(inTheWay(at(0, 0), [at(1, 0)])).toBe(false)
    expect(inTheWay(at(0, 0), [at(0.9, 0)])).toBe(true)
  })
  test('a turned piece is measured at its real angle, not by the box round it', () => {
    const long = { width: 2, depth: 0.2, spin: Math.PI / 4 }
    // It runs from front left to back right, so the front right corner is free.
    const hits = [
      at(0.6, 0.6, { width: 0.3, depth: 0.3 }),
      at(0.6, -0.6, { width: 0.3, depth: 0.3 }),
    ]
    expect(hits.map((one) => overlap(at(0, 0, long), one))).toEqual([false, true])
  })
  test('a rug is never in the way', () => {
    expect(inTheWay(at(0, 0), [at(0, 0, { height: 0.01 })])).toBe(false)
    expect(inTheWay(at(0, 0, { height: 0.01 }), [at(0, 0)])).toBe(false)
  })
  test('a chair pushes in at a table, but not right under it or through a low one', () => {
    const table = at(0, 0, { width: 2, height: 0.75, table: true })
    const chair = { width: 0.5, depth: 0.5, height: 0.9 }
    expect(inTheWay(at(0, 0.6, chair), [table])).toBe(false)
    expect(inTheWay(at(0, 0.1, chair), [table])).toBe(true)
    expect(inTheWay(at(0, 0.6, chair), [{ ...table, height: 0.45 }])).toBe(true)
  })
  test('something on a table is not in the way of it', () => {
    const vase = at(0, 0, { width: 0.2, depth: 0.2, height: 0.3, base: 0.75 })
    expect(inTheWay(vase, [at(0, 0, { height: 0.75, table: true })])).toBe(false)
  })
  test('only small things go on top', () => {
    const top = { width: 1.2, depth: 0.8 }
    expect(goesOnTop({ width: 0.3, depth: 0.3, height: 0.4 }, top)).toBe(true)
    expect(goesOnTop({ width: 0.9, depth: 0.7, height: 0.7 }, top)).toBe(false)
  })
})

test('the camera stands back far enough for the room, and further on a narrow screen', () => {
  const info = { ...room, id: 'r', name: 'Room' } as never
  const angles = { azimuth: Math.PI / 5, polar: Math.PI / 3 }
  const wide = roomFillDistance(info, { fov: 50, aspect: 1.8 }, angles)
  const phone = roomFillDistance(info, { fov: 50, aspect: 0.5 }, angles)
  expect(wide).toBeGreaterThan(5)
  expect(wide).toBeLessThan(11)
  expect(phone).toBeGreaterThan(wide * 1.5)
})
