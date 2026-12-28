// The studio's navigation panel: what each slider means and how far it may go.
// Pure helpers plus a tiny store the camera publishes into, so the panel never touches Three.js.

import { nearestFit, type ShapedRoom } from './room-shape'

export type NavView = {
  /** Turn around the room, radians. */
  azimuth: number
  /** Angle down from straight above, radians. */
  tilt: number
  /** Distance from the point being looked at, metres. */
  distance: number
  /** Look-at point shifted along the screen's left-right, metres from the room centre. */
  across: number
  /** Look-at point shifted along the way the camera faces, metres from the room centre. */
  along: number
  /** Look-at point height, metres. */
  height: number
  /** The furthest the camera may tilt right now (the ceiling view allows more). */
  maxTilt: number
}

export type NavViewAxis = keyof NavView
export type NavViewLimits = Record<NavViewAxis, { min: number; max: number; step: number }>

export const NAV_EVENT = 'customer-nav'
export type NavCommand = { axis: NavViewAxis; value: number }

let current: NavView | null = null
const listeners = new Set<() => void>()

export const navViewStore = {
  get: () => current,
  set(next: NavView) {
    if (
      current &&
      (Object.keys(next) as NavViewAxis[]).every(
        (key) => Math.abs(next[key] - current![key]) < 1e-4,
      )
    )
      return
    current = next
    for (const listener of listeners) listener()
  },
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
  clear() {
    current = null
    for (const listener of listeners) listener()
  },
}

export function sendNavCommand(command: NavCommand) {
  window.dispatchEvent(new CustomEvent<NavCommand>(NAV_EVENT, { detail: command }))
}

export const STEP_SIZES = [1, 2, 5, 10] as const
export type StepSize = (typeof STEP_SIZES)[number]
export const DEFAULT_STEP: StepSize = 5

const METRES_PER_INCH = 0.0254

/** A click moves by this many inches (or, for turning, degrees). */
export const inchesToMetres = (inches: number) => inches * METRES_PER_INCH

/**
 * A move as the viewer sees it, in world metres: `right` and `forward` are fractions of the step
 * (-1, 0 or 1), turned by how far the view has been rotated so "right" is always screen-right.
 */
export function screenMove(azimuth: number, right: number, forward: number, metres: number) {
  const dx = (Math.cos(azimuth) * right - Math.sin(azimuth) * forward) * metres
  const dz = (-Math.sin(azimuth) * right - Math.cos(azimuth) * forward) * metres
  return { dx: Math.abs(dx) < 1e-12 ? 0 : dx, dz: Math.abs(dz) < 1e-12 ? 0 : dz }
}

export type FloorItemPose = { x: number; z: number; spin: number }
/** `height` keeps it out from under a slope that is too low for it. */
export type Footprint = { width: number; depth: number; height?: number }
export type RoomBox = ShapedRoom & { height?: number }

const WALL_GAP = 0.02

/** Half the room-aligned box a footprint takes up once turned by `spin` radians. */
export function turnedHalfExtent(footprint: Footprint, spin: number) {
  const c = Math.abs(Math.cos(spin))
  const s = Math.abs(Math.sin(spin))
  return {
    x: (c * footprint.width + s * footprint.depth) / 2,
    z: (s * footprint.width + c * footprint.depth) / 2,
  }
}

/** The centre positions that keep a turned footprint inside the room's clear floor. */
export function floorItemLimits(room: RoomBox, footprint: Footprint, spin: number) {
  const half = turnedHalfExtent(footprint, spin)
  const x = Math.max(0, room.width / 2 - half.x - WALL_GAP)
  const z = Math.max(0, room.length / 2 - half.z - WALL_GAP)
  return { x: { min: -x, max: x }, z: { min: -z, max: z } }
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** A pose forced inside the room; turning an item near a wall pushes it back in, never out. */
export function fitFloorItem(
  room: RoomBox,
  footprint: Footprint,
  pose: FloorItemPose,
): FloorItemPose {
  if (room.shape) {
    const half = turnedHalfExtent(footprint, pose.spin)
    const box = { x: half.x + WALL_GAP, z: half.z + WALL_GAP }
    // A piece too tall or too big to stand clear anywhere is at least kept in the room.
    const put = nearestFit(room, box, pose, footprint.height) ??
      nearestFit(room, box, pose) ??
      nearestFit(room, { x: 0, z: 0 }, pose) ?? { x: 0, z: 0 }
    return { spin: pose.spin, x: put.x, z: put.z }
  }
  const limits = floorItemLimits(room, footprint, pose.spin)
  return {
    spin: pose.spin,
    x: clamp(pose.x, limits.x.min, limits.x.max),
    z: clamp(pose.z, limits.z.min, limits.z.max),
  }
}

/** Spin in whole degrees, 0 to 359, for the slider and its label. */
export function spinDegrees(radians: number) {
  const degrees = Math.round((radians * 180) / Math.PI) % 360
  return degrees < 0 ? degrees + 360 : degrees
}

export const degreesToRadians = (degrees: number) => (degrees * Math.PI) / 180

/** What the panel says is being moved. */
export function movingLabel(selected: { type: string; name?: string | null } | undefined) {
  if (!selected || selected.type !== 'item') return { kind: 'view' as const, text: 'Moving: View' }
  return { kind: 'item' as const, text: `Moving: ${selected.name?.trim() || 'Item'}` }
}

export type WallBox = {
  length: number
  height: number
  /** The height left under a sloping ceiling between two places along the wall. */
  topOver?: (from: number, to: number) => number
}
export type WallItemSize = { width: number; height: number }

const EYE_LEVEL = 1.5

/**
 * Where something hung on a wall first goes: centred along the wall, its middle at eye level,
 * kept inside the wall's length and height. `y` is the height of its bottom edge.
 */
export function wallItemSeat(wall: WallBox, size: WallItemSize, bottom?: number) {
  const half = size.width / 2
  return {
    x: clamp(wall.length / 2, half, Math.max(half, wall.length - half)),
    y: clamp(bottom ?? EYE_LEVEL - size.height / 2, 0, Math.max(0, wall.height - size.height)),
  }
}

/**
 * Which way along a wall a Left/right click slides an item: +1 toward the wall's end, -1 toward
 * its start. It follows screen-right when the wall runs across the view, and screen-forward when
 * the view is side-on to the wall, so the buttons always do something.
 */
export function alongWall(azimuth: number, wallDirection: { x: number; z: number }, right: 1 | -1) {
  const across = screenMove(azimuth, 1, 0, 1)
  const ahead = screenMove(azimuth, 0, 1, 1)
  const r = across.dx * wallDirection.x + across.dz * wallDirection.z
  const f = ahead.dx * wallDirection.x + ahead.dz * wallDirection.z
  const along = Math.abs(r) >= 0.35 ? r : f
  return (along >= 0 ? 1 : -1) * right
}

/**
 * A wall item after a click: slid `along` the wall (+1 toward its end, -1 toward its start, in
 * metres), raised by `up` and turned `turn` radians in the plane of the wall. It turns about its
 * middle, and the whole turned item stays inside the wall. `x`/`y` are where the item's base
 * centre sits, as stored; `roll` counts anticlockwise as seen from the room.
 */
export function placeWallItem(
  wall: WallBox,
  size: WallItemSize,
  pose: { x: number; y: number; roll: number; side: 'front' | 'back' },
  change: { along: number; up: number; turn: number },
) {
  // On the back face the item's own left-right runs the other way along the wall.
  const k = pose.side === 'back' ? 1 : -1
  const half = size.height / 2
  const centreX = pose.x + k * Math.sin(pose.roll) * half
  const centreY = pose.y + Math.cos(pose.roll) * half
  const roll = pose.roll + change.turn
  const c = Math.abs(Math.cos(roll))
  const s = Math.abs(Math.sin(roll))
  const reachX = (c * size.width + s * size.height) / 2
  const reachY = (s * size.width + c * size.height) / 2
  const nextX = clamp(centreX + change.along, reachX, Math.max(reachX, wall.length - reachX))
  const top = Math.min(wall.height, wall.topOver?.(nextX - reachX, nextX + reachX) ?? wall.height)
  const nextY = clamp(centreY + change.up, reachY, Math.max(reachY, top - reachY))
  const x = nextX - k * Math.sin(roll) * half
  return {
    x,
    y: nextY - Math.cos(roll) * half,
    roll,
    t: wall.length > 0 ? x / wall.length : 0,
  }
}
