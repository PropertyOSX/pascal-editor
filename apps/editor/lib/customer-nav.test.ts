import { describe, expect, test } from 'bun:test'
import {
  alongWall,
  degreesToRadians,
  fitFloorItem,
  floorItemLimits,
  inchesToMetres,
  movingLabel,
  navViewStore,
  placeWallItem,
  STEP_SIZES,
  screenMove,
  spinDegrees,
  turnedHalfExtent,
  wallItemSeat,
} from './customer-nav'

const room = { width: 4, length: 5 }
const chair = { width: 1, depth: 0.5 }

describe('floor item limits', () => {
  test('a footprint turned a quarter swaps its half-extents', () => {
    const flat = turnedHalfExtent(chair, 0)
    const turned = turnedHalfExtent(chair, Math.PI / 2)
    expect(flat.x).toBeCloseTo(0.5)
    expect(flat.z).toBeCloseTo(0.25)
    expect(turned.x).toBeCloseTo(0.25)
    expect(turned.z).toBeCloseTo(0.5)
  })

  test('the item may travel until its edge meets the wall gap', () => {
    const limits = floorItemLimits(room, chair, 0)
    expect(limits.x.max).toBeCloseTo(2 - 0.5 - 0.02)
    expect(limits.z.max).toBeCloseTo(2.5 - 0.25 - 0.02)
    expect(limits.x.min).toBeCloseTo(-limits.x.max)
  })

  test('an item bigger than the room sits in the middle rather than reversing the range', () => {
    const limits = floorItemLimits({ width: 1, length: 1 }, { width: 3, depth: 3 }, 0)
    expect(limits.x).toEqual({ min: -0, max: 0 })
  })

  test('turning next to a wall pulls the item back inside', () => {
    const narrow = fitFloorItem(room, chair, { x: 1.7, z: 0, spin: Math.PI / 2 })
    expect(narrow.x).toBeCloseTo(1.7)
    const wide = fitFloorItem(room, chair, { x: 1.7, z: 0, spin: 0 })
    expect(wide.x).toBeCloseTo(2 - 0.5 - 0.02)
    const pushedOut = fitFloorItem({ width: 4, length: 1 }, chair, {
      x: 0,
      z: 0.4,
      spin: Math.PI / 2,
    })
    expect(pushedOut.z).toBe(0)
  })
})

describe('labels and angles', () => {
  test('spin is whole degrees between 0 and 359', () => {
    expect(spinDegrees(0)).toBe(0)
    expect(spinDegrees(degreesToRadians(90))).toBe(90)
    expect(spinDegrees(degreesToRadians(-90))).toBe(270)
    expect(spinDegrees(degreesToRadians(360))).toBe(0)
  })

  test('the indicator names the view, or the selected item', () => {
    expect(movingLabel(undefined)).toEqual({ kind: 'view', text: 'Moving: View' })
    expect(movingLabel({ type: 'wall', name: 'Wall' })).toEqual({
      kind: 'view',
      text: 'Moving: View',
    })
    expect(movingLabel({ type: 'item', name: ' Tea Table ' })).toEqual({
      kind: 'item',
      text: 'Moving: Tea Table',
    })
    expect(movingLabel({ type: 'item', name: '' })).toEqual({ kind: 'item', text: 'Moving: Item' })
  })
})

describe('the published view', () => {
  test('listeners hear a change, not a repeat of the same view', () => {
    let heard = 0
    const off = navViewStore.subscribe(() => heard++)
    const view = { azimuth: 1, tilt: 1, distance: 5, across: 0, along: 0, height: 1, maxTilt: 1.5 }
    navViewStore.set(view)
    navViewStore.set({ ...view, azimuth: 1.00001 })
    navViewStore.set({ ...view, azimuth: 1.5 })
    off()
    navViewStore.clear()
    expect(heard).toBe(2)
  })
})

describe('click steps', () => {
  test('the choices are 1, 2, 5 and 10 inches', () => {
    expect([...STEP_SIZES]).toEqual([1, 2, 5, 10])
    expect(inchesToMetres(10)).toBeCloseTo(0.254)
  })

  test('right and forward follow the way the view is turned', () => {
    expect(screenMove(0, 1, 0, 1)).toEqual({ dx: 1, dz: 0 })
    expect(screenMove(0, 0, 1, 1)).toEqual({ dx: 0, dz: -1 })
    const turned = screenMove(Math.PI / 2, 1, 0, 1)
    expect(turned.dx).toBe(0)
    expect(turned.dz).toBeCloseTo(-1)
    const ahead = screenMove(Math.PI / 2, 0, 1, 1)
    expect(ahead.dx).toBeCloseTo(-1)
    expect(ahead.dz).toBe(0)
  })

  test('left and back are the opposite moves', () => {
    const right = screenMove(0.7, 1, 0, 0.3)
    const left = screenMove(0.7, -1, 0, 0.3)
    expect(left.dx).toBeCloseTo(-right.dx)
    expect(left.dz).toBeCloseTo(-right.dz)
  })
})

describe('wall items', () => {
  const wall = { length: 4, height: 2.6 }

  test('first hang centred along the wall with the middle at eye level', () => {
    const seat = wallItemSeat(wall, { width: 0.8, height: 0.6 })
    expect(seat.x).toBeCloseTo(2)
    expect(seat.y).toBeCloseTo(1.2)
  })

  test('are kept inside the wall, whatever size or height is asked for', () => {
    expect(wallItemSeat(wall, { width: 0.8, height: 3 }).y).toBe(0)
    expect(wallItemSeat(wall, { width: 0.8, height: 0.6 }, 5).y).toBeCloseTo(2)
    expect(wallItemSeat(wall, { width: 0.8, height: 0.6 }, -1).y).toBe(0)
    expect(wallItemSeat({ length: 0.5, height: 2.6 }, { width: 0.8, height: 0.6 }).x).toBeCloseTo(
      0.4,
    )
  })

  test('Left/right follow the screen when the wall runs across it', () => {
    const east = { x: 1, z: 0 }
    expect(alongWall(0, east, 1)).toBe(1)
    expect(alongWall(0, east, -1)).toBe(-1)
    // The same wall seen from the other side swaps the buttons.
    expect(alongWall(Math.PI, east, 1)).toBe(-1)
  })

  test('still do something when the view is side-on to the wall', () => {
    const north = { x: 0, z: -1 }
    const a = alongWall(0, north, 1)
    expect(Math.abs(a)).toBe(1)
    expect(alongWall(0, north, -1)).toBe(-a)
  })

  test('a click slides and lifts it but never past the wall edges', () => {
    const size = { width: 1, height: 0.5 }
    const flat = { roll: 0, side: 'front' as const }
    const still = { along: 0, up: 0, turn: 0 }
    const moved = placeWallItem(
      wall,
      size,
      { x: 2, y: 1, ...flat },
      { ...still, along: 0.1, up: 0.2 },
    )
    expect(moved.x).toBeCloseTo(2.1)
    expect(moved.y).toBeCloseTo(1.2)
    expect(moved.t).toBeCloseTo(2.1 / 4)
    const high = placeWallItem(wall, size, { x: 3.4, y: 2, ...flat }, { ...still, along: 1, up: 1 })
    expect(high.x).toBeCloseTo(3.5)
    expect(high.y).toBeCloseTo(2.1)
    const low = placeWallItem(
      wall,
      size,
      { x: 0.6, y: 0.1, ...flat },
      { ...still, along: -1, up: -1 },
    )
    expect(low.x).toBeCloseTo(0.5)
    expect(low.y).toBeCloseTo(0)
  })

  test('turning in the plane of the wall keeps the middle of the item where it was', () => {
    const size = { width: 1, height: 0.5 }
    for (const side of ['front', 'back'] as const) {
      const start = { x: 2, y: 1, roll: 0, side }
      const turned = placeWallItem(wall, size, start, { along: 0, up: 0, turn: Math.PI / 2 })
      // A quarter turn about the middle: the middle is 0.25 above the base before and after.
      const k = side === 'back' ? 1 : -1
      expect(turned.x + k * Math.sin(turned.roll) * 0.25).toBeCloseTo(2)
      expect(turned.y + Math.cos(turned.roll) * 0.25).toBeCloseTo(1.25)
      expect(turned.roll).toBeCloseTo(Math.PI / 2)
    }
  })

  test('a turned item still fits inside the wall', () => {
    const size = { width: 1, height: 0.5 }
    const nearTop = { x: 2, y: 2.35, roll: 0, side: 'front' as const }
    // Turned upright it is 1 m tall, so it is pushed down until it fits under the top.
    const turned = placeWallItem(wall, size, nearTop, { along: 0, up: 0, turn: Math.PI / 2 })
    const middle = turned.y + Math.cos(turned.roll) * 0.25
    expect(middle + 0.5).toBeLessThanOrEqual(2.6 + 1e-9)
  })
})
