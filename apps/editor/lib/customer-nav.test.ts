import { describe, expect, test } from 'bun:test'
import {
  degreesToRadians,
  inchesToMetres,
  screenMove,
  STEP_SIZES,
  fitFloorItem,
  floorItemLimits,
  movingLabel,
  navViewStore,
  spinDegrees,
  turnedHalfExtent,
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
