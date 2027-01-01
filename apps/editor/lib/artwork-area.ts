import type { Area } from './artwork-on-wall'

// Moving and resizing an artwork on a wall by hand: how far it may go, where it catches, and what stops it.
// Metres, from the wall's bottom left corner as someone in the room facing it sees it.

type Wall = { width: number; height: number }
export type Corner = 'nw' | 'ne' | 'se' | 'sw'
/** The middle lines an artwork has caught on, to draw them. */
export type Guides = { across: boolean; up: boolean }

export const SMALLEST = 0.1
const EPS = 1e-6
const hold = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

export const middleOf = (wall: Wall, area: Area): Area => ({
  ...area,
  x: (wall.width - area.w) / 2,
  y: (wall.height - area.h) / 2,
})

export const fitsOn = (wall: Wall, area: Pick<Area, 'w' | 'h'>) =>
  area.w <= wall.width + EPS && area.h <= wall.height + EPS

export const keepOn = (wall: Wall, area: Area): Area => ({
  ...area,
  x: hold(area.x, 0, Math.max(0, wall.width - area.w)),
  y: hold(area.y, 0, Math.max(0, wall.height - area.h)),
})

/** A dragged artwork, kept on the wall and caught by the wall's middle when it comes within `reach` of it. */
export function dragTo(wall: Wall, area: Area, reach: number): { area: Area; guides: Guides } {
  const kept = keepOn(wall, area)
  const middle = middleOf(wall, area)
  const guides = {
    across: Math.abs(kept.x - middle.x) <= reach,
    up: Math.abs(kept.y - middle.y) <= reach,
  }
  return {
    area: { ...kept, x: guides.across ? middle.x : kept.x, y: guides.up ? middle.y : kept.y },
    guides,
  }
}

/** One corner pulled to a place on the wall; the corner across from it stays put. */
export function pullCorner(
  wall: Wall,
  area: Area,
  corner: Corner,
  to: { x: number; y: number },
): Area {
  const [right, top] = [area.x + area.w, area.y + area.h]
  const west = corner === 'nw' || corner === 'sw'
  const south = corner === 'sw' || corner === 'se'
  const x0 = west ? hold(to.x, 0, right - SMALLEST) : area.x
  const x1 = west ? right : hold(to.x, area.x + SMALLEST, wall.width)
  const y0 = south ? hold(to.y, 0, top - SMALLEST) : area.y
  const y1 = south ? top : hold(to.y, area.y + SMALLEST, wall.height)
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

export const overlaps = (a: Area, b: Area) =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > EPS &&
  Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > EPS

/**
 * How far an artwork gets towards where it is dragged before another one on the wall stops it. It slides along
 * what it meets. `from` must be clear of the others.
 */
export function slideTo(from: Area, to: Area, others: readonly Area[]): Area {
  const along = (start: Area, axis: 'x' | 'y', goal: number) => {
    const [side, cross, span] =
      axis === 'x' ? (['w', 'y', 'h'] as const) : (['h', 'x', 'w'] as const)
    let at = goal
    for (const other of others) {
      const level =
        Math.min(start[cross] + start[span], other[cross] + other[span]) -
          Math.max(start[cross], other[cross]) >
        EPS
      if (!level) continue
      if (goal > start[axis] && other[axis] >= start[axis] + start[side] - EPS)
        at = Math.min(at, other[axis] - start[side])
      if (goal < start[axis] && other[axis] + other[side] <= start[axis] + EPS)
        at = Math.max(at, other[axis] + other[side])
    }
    return { ...start, [axis]: at }
  }
  const straight = { ...from, x: to.x, y: to.y }
  const ways = [along(along(from, 'x', to.x), 'y', to.y), along(along(from, 'y', to.y), 'x', to.x)]
  const far = (area: Area) => Math.hypot(area.x - straight.x, area.y - straight.y)
  return far(ways[0]!) <= far(ways[1]!) ? ways[0]! : ways[1]!
}
