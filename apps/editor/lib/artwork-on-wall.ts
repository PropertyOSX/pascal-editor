import type { AnyNode, WallNode } from '@pascal-app/core/schema'
import type { ArtworkStyle, Hole } from './maker-layout'
import { previewUrl } from './maker-layout'
import { ceilingAlong } from './room-loft'
import { faceKeyOf } from './room-resize'
import { roomOutline, type ShapedRoom } from './room-shape'

// Where a customer's artwork sits on the walls of their room: which side of each wall faces the room, where
// its doors and windows are, and how to lay one picture across one part of it at real size.

type Nodes = Readonly<Record<string, AnyNode | undefined>>
type Point = { x: number; z: number }
export type RoomWall = {
  id: string
  /** Its place clockwise round the room; in a plain room, Wall 1 is 0. */
  index: number
  name: string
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

export function roomWalls(nodes: Nodes, room: ShapedRoom & { height: number }): RoomWall[] {
  // Walls stand on the level itself; the room's own floor is the top of its slab, a little higher.
  const slab = Object.values(nodes).find((node) => node?.type === 'slab')
  const floor = slab?.type === 'slab' ? slab.elevation : 0
  const walls = new Map(
    Object.values(nodes)
      .filter((node): node is WallNode => node?.type === 'wall' && !node.curveOffset)
      .map((wall) => [faceKeyOf(wall), wall]),
  )
  return roomOutline(room).faces.flatMap((clear, index): RoomWall[] => {
    const wall = walls.get(clear.key)
    // Under a slope the picture is laid out for the highest part of the wall and trimmed with it.
    const height = Math.max(...ceilingAlong(room, clear.from, clear.to).map(({ y }) => y))
    if (!wall || clear.length < 0.2 || height < 0.2) return []
    const [dx, dz] = [wall.end[0] - wall.start[0], wall.end[1] - wall.start[1]]
    const length = Math.hypot(dx, dz)
    const run = { x: dx / length, z: dz / length }
    const normal = { x: clear.inward[0], z: clear.inward[1] }
    // Facing the wall from inside, right is the view direction turned a quarter.
    const right = { x: normal.z, z: -normal.x || 0 }
    const along = right.x * run.x + right.z * run.z > 0 ? 1 : -1
    const corner = { x: clear.from[0], z: clear.from[1] }
    const start = (corner.x - wall.start[0]) * run.x + (corner.z - wall.start[1]) * run.z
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
    return [
      {
        id: wall.id,
        index,
        name: clear.name,
        // Side a is on the left of the way the wall was drawn.
        face: -run.z * normal.x + run.x * normal.z > 0 ? 'a' : 'b',
        width: clear.length,
        height,
        holes,
        corner,
        right,
        normal,
        start,
        along,
        floor,
      },
    ]
  })
}

export type Area = { x: number; y: number; w: number; h: number }

/** Doors and windows that touch an area, measured from the area's bottom left. */
export const holesIn = (wall: RoomWall, area: Area): Hole[] =>
  wall.holes
    .map((hole) => ({ ...hole, x: hole.x - area.x, y: hole.y - area.y }))
    .filter(
      (hole) => hole.x < area.w && hole.y < area.h && hole.x + hole.w > 0 && hole.y + hole.h > 0,
    )

/** Whether one door or window takes up the whole area, so there is no wall to put an artwork on. */
export const allHole = (holes: readonly Hole[], area: Pick<Area, 'w' | 'h'>) =>
  holes.some(
    (hole) => hole.x <= 0 && hole.y <= 0 && hole.x + hole.w >= area.w && hole.y + hole.h >= area.h,
  )

/** The part of the wall face the artwork covers, in the wall's own measure. */
export function areaBounds(wall: RoomWall, area: Area) {
  const ends = [wall.start + wall.along * area.x, wall.start + wall.along * (area.x + area.w)]
  return { u0: Math.min(...ends), u1: Math.max(...ends), v0: area.y, v1: area.y + area.h }
}

/** A painted part of the wall face as an area of it: `areaBounds` the other way round. */
export function boundsArea(
  wall: RoomWall,
  bounds: { u0?: number; u1?: number; v0?: number; v1?: number },
): Area {
  const left = (u: number) => (u - wall.start) * wall.along
  const ends = [
    bounds.u0 === undefined ? (wall.along > 0 ? 0 : wall.width) : left(bounds.u0),
    bounds.u1 === undefined ? (wall.along > 0 ? wall.width : 0) : left(bounds.u1),
  ]
  const [low, high] = [bounds.v0 ?? 0, bounds.v1 ?? wall.height]
  return { x: Math.min(...ends), y: low, w: Math.abs(ends[1]! - ends[0]!), h: high - low }
}

const EDGE = 0.0005

/**
 * One picture laid once across the area. Wall surfaces carry map coordinates in metres of the room itself
 * (see applyWorldPlanarWallUVs), which run backwards on two of the walls and downwards on all of them.
 */
export function artworkMaterial(wall: RoomWall, area: Area, id: string, style: ArtworkStyle) {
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
