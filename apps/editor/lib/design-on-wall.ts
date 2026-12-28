import type { AnyNode, WallNode } from '@pascal-app/core/schema'
import type { DesignStyle, Hole } from './maker-layout'
import { previewUrl } from './maker-layout'

// Where a customer's design sits on the walls of their room: which side of each wall faces the room, where
// its doors and windows are, and how to lay one picture across one part of it at real size.

type Nodes = Readonly<Record<string, AnyNode | undefined>>
type Point = { x: number; z: number }
export type RoomWall = {
  id: string
  /** 0 to 3, matching the Wall 1 to Wall 4 buttons. */
  index: number
  face: 'a' | 'b'
  /** Clear size between the neighbouring walls and from floor to ceiling. */
  width: number
  height: number
  holes: Hole[]
  /** The bottom left corner as seen from the room, the way to the right, and the side facing the room. */
  corner: Point
  right: Point
  normal: Point
  /** Metres along the wall's own line at the left corner, and which way that line runs. */
  start: number
  along: 1 | -1
  floor: number
}

export function roomWalls(nodes: Nodes, roomHeight: number): RoomWall[] {
  // Walls stand on the level itself; the room's own floor is the top of its slab, a little higher.
  const slab = Object.values(nodes).find((node) => node?.type === 'slab')
  const floor = slab?.type === 'slab' ? slab.elevation : 0
  const walls = Object.values(nodes).filter(
    (node): node is WallNode => node?.type === 'wall' && !node.curveOffset,
  )
  const corners = walls.flatMap((wall) => [wall.start, wall.end])
  const middle = {
    x: corners.reduce((sum, p) => sum + p[0], 0) / corners.length,
    z: corners.reduce((sum, p) => sum + p[1], 0) / corners.length,
  }
  const found: RoomWall[] = []
  for (const wall of walls) {
    const [dx, dz] = [wall.end[0] - wall.start[0], wall.end[1] - wall.start[1]]
    const length = Math.hypot(dx, dz)
    if (length < 0.2) continue
    const run = { x: dx / length, z: dz / length }
    const left = { x: -run.z, z: run.x }
    const towards = (middle.x - wall.start[0]) * left.x + (middle.z - wall.start[1]) * left.z
    const normal = towards > 0 ? left : { x: -left.x, z: -left.z }
    // Facing the wall from inside, right is the view direction turned a quarter.
    const right = { x: normal.z, z: -normal.x }
    const along = right.x * run.x + right.z * run.z > 0 ? 1 : -1
    // Wall lines run half a wall past the clear corner at each end.
    const inset = (wall.thickness ?? 0.1) / 2
    const start = along === 1 ? inset : length - inset
    const width = length - inset * 2
    const holes = (wall.children ?? []).flatMap((id) => {
      const child = nodes[id]
      if (child?.type !== 'door' && child?.type !== 'window') return []
      const centre = (child.position[0] - start) * along
      const bottom = child.position[1] - child.height / 2 - floor
      return [
        {
          x: centre - child.width / 2,
          y: Math.max(0, bottom),
          w: child.width,
          h: child.height + Math.min(0, bottom),
        },
      ]
    })
    const index =
      Math.abs(normal.z) > Math.abs(normal.x) ? (normal.z > 0 ? 0 : 2) : normal.x < 0 ? 1 : 3
    found.push({
      id: wall.id,
      index,
      face: towards > 0 ? 'a' : 'b',
      width,
      height: roomHeight,
      holes,
      corner: { x: wall.start[0] + run.x * start, z: wall.start[1] + run.z * start },
      right,
      normal,
      start,
      along,
      floor,
    })
  }
  return found.sort((a, b) => a.index - b.index)
}

export type Area = { x: number; y: number; w: number; h: number }

/** Doors and windows that touch an area, measured from the area's bottom left. */
export const holesIn = (wall: RoomWall, area: Area): Hole[] =>
  wall.holes
    .map((hole) => ({ ...hole, x: hole.x - area.x, y: hole.y - area.y }))
    .filter(
      (hole) => hole.x < area.w && hole.y < area.h && hole.x + hole.w > 0 && hole.y + hole.h > 0,
    )

/** The part of the wall face the design covers, in the wall's own measure. */
export function areaBounds(wall: RoomWall, area: Area) {
  const ends = [wall.start + wall.along * area.x, wall.start + wall.along * (area.x + area.w)]
  return { u0: Math.min(...ends), u1: Math.max(...ends), v0: area.y, v1: area.y + area.h }
}

const EDGE = 0.0005

/**
 * One picture laid once across the area. Wall surfaces carry map coordinates in metres of the room itself
 * (see applyWorldPlanarWallUVs), which run backwards on two of the walls and downwards on all of them.
 */
export function designMaterial(wall: RoomWall, area: Area, id: string, style: DesignStyle) {
  const across = (distance: number) => {
    const x = wall.corner.x + wall.right.x * distance
    const z = wall.corner.z + wall.right.z * distance
    if (Math.abs(wall.normal.x) >= Math.abs(wall.normal.z)) return wall.normal.x >= 0 ? z : -z
    return wall.normal.z >= 0 ? x : -x
  }
  const left = across(area.x)
  const inside = 1 - 2 * EDGE
  const repeatX = inside / (across(area.x + area.w) - left)
  const bottom = wall.floor + area.y
  return {
    preset: 'custom' as const,
    properties: {
      color: '#ffffff',
      roughness: style === 'tiles' ? 0.25 : style === 'mosaic' ? 0.35 : 0.9,
      metalness: 0,
      opacity: 1,
      transparent: false,
      side: 'front' as const,
    },
    texture: {
      url: previewUrl(id, style),
      repeat: [repeatX, -inside / area.h] as [number, number],
      offset: [EDGE - left * repeatX, EDGE + ((1 - bottom) * inside) / area.h] as [number, number],
    },
  }
}
