import { describe, expect, test } from 'bun:test'
import { dragTo, keepOn, middleOf, overlaps, pullCorner, slideTo } from './artwork-area'
import { allHole } from './artwork-on-wall'

const wall = { width: 4, height: 2.4 }
const area = { x: 1, y: 0.5, w: 1, h: 0.8 }

describe('an artwork moved by hand', () => {
  test('stays on the wall', () => {
    expect(keepOn(wall, { ...area, x: 9, y: -3 })).toEqual({ ...area, x: 3, y: 0 })
  })

  test('catches the middle of the wall each way, and says so', () => {
    const caught = dragTo(wall, { ...area, x: 1.52, y: 0.2 }, 0.05)
    expect(caught.area).toEqual({ ...area, x: 1.5, y: 0.2 })
    expect(caught.guides).toEqual({ across: true, up: false })
    expect(dragTo(wall, { ...area, x: 1.6, y: 0.81 }, 0.05).guides).toEqual({
      across: false,
      up: true,
    })
    expect(middleOf(wall, area)).toEqual({ ...area, x: 1.5, y: expect.closeTo(0.8, 9) })
  })

  test('a corner pulls while the one across stays put, never off the wall or inside out', () => {
    const bigger = pullCorner(wall, area, 'ne', { x: 9, y: 2 })
    expect(bigger).toEqual({ x: 1, y: 0.5, w: 3, h: 1.5 })
    const tiny = pullCorner(wall, area, 'sw', { x: 5, y: 5 })
    expect(tiny.x + tiny.w).toBeCloseTo(2)
    expect(tiny.y + tiny.h).toBeCloseTo(1.3)
    expect(tiny.w).toBeCloseTo(0.1)
  })
})

test('an artwork wholly inside a window has no wall to go on', () => {
  const size = { w: 1, h: 1 }
  expect(allHole([{ x: -0.2, y: -0.1, w: 1.5, h: 1.2 }], size)).toBe(true)
  expect(allHole([{ x: 0.2, y: -0.1, w: 1.5, h: 1.2 }], size)).toBe(false)
  expect(allHole([], size)).toBe(false)
})

describe('an artwork meeting another on the wall', () => {
  const other = { x: 2.5, y: 0.4, w: 1, h: 1 }

  test('stops against it, however fast it is dragged', () => {
    const stopped = slideTo(area, { ...area, x: 3 }, [other])
    expect(stopped).toEqual({ ...area, x: 1.5 })
    expect(overlaps(stopped, other)).toBe(false)
  })

  test('slides round it where there is room', () => {
    const past = slideTo(area, { ...area, x: 3, y: 1.5 }, [other])
    expect(past).toEqual({ ...area, x: 3, y: 1.5 })
  })

  test('is not held by one it does not meet', () => {
    expect(slideTo(area, { ...area, x: 0 }, [other]).x).toBe(0)
  })
})
