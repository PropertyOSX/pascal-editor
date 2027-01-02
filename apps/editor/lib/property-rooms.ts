import { z } from 'zod'
import { MAX_ROOMS_PER_PROPERTY, propertyName } from './property-admin'
import { MAX_FITTINGS, roomFitting } from './room-fittings'
import { roomOutline, roomShape } from './room-shape'

const dimension = z.number().finite().positive()
export const newRoom = z.object({
  width: dimension,
  length: dimension,
  height: dimension,
  shape: roomShape.optional(),
  /** Left out, the room is called by its number. */
  name: z.string().trim().min(1).max(80).optional(),
  /** Doors and windows it starts with. */
  fittings: z.array(roomFitting).max(MAX_FITTINGS).optional(),
})
export type NewRoom = z.infer<typeof newRoom>
export const propertyInput = z.object({
  name: propertyName.optional(),
  rooms: z.array(newRoom).min(1).max(MAX_ROOMS_PER_PROPERTY),
})
export const roomInfo = z.object({
  width: dimension,
  length: dimension,
  height: dimension,
  number: z.number().int().positive(),
  /** Missing for a plain rectangle. */
  shape: roomShape.optional(),
})
export type RoomInfo = z.infer<typeof roomInfo>

// The whole room seen from above and the side: orbit about its middle, zoom between
// close-up and the full dollhouse, pan only as far as the walls.
export function orbitView({ width, length, height }: RoomInfo) {
  const diagonal = Math.hypot(width, length, height)
  return {
    target: { x: 0, y: height * 0.4, z: 0 },
    start: diagonal * 1.1,
    minDistance: Math.min(0.8, diagonal / 4),
    maxDistance: diagonal * 2.2,
    pan: { x: width / 2, y: height, z: length / 2 },
  }
}

/**
 * How far back the camera stands for the whole room to fill the picture. `azimuth` and `polar` are
 * the camera's own angles; `fill` is the share of the picture, across or up, the room may take.
 */
export function roomFillDistance(
  { width, length, height }: RoomInfo,
  lens: { fov: number; aspect: number },
  { azimuth, polar }: { azimuth: number; polar: number },
  fill = 0.84,
) {
  const { target } = orbitView({ width, length, height } as RoomInfo)
  const up = Math.tan((lens.fov * Math.PI) / 360) * fill
  const across = up * lens.aspect
  const [sa, ca, sp, cp] = [Math.sin(azimuth), Math.cos(azimuth), Math.sin(polar), Math.cos(polar)]
  let distance = 0
  for (const x of [-width / 2, width / 2])
    for (const y of [0, height])
      for (const z of [-length / 2, length / 2]) {
        const [dx, dy, dz] = [x - target.x, y - target.y, z - target.z]
        const towards = dx * sp * sa + dy * cp + dz * sp * ca
        const right = Math.abs(dx * ca - dz * sa)
        const rise = Math.abs(-dx * cp * sa + dy * sp - dz * cp * ca)
        distance = Math.max(distance, towards + right / across, towards + rise / up)
      }
  return distance
}

// Square-on to one of the main walls (0 is Wall 1), from the room side, whole wall in frame.
export function wallView(room: RoomInfo, index: number, fovDegrees: number, aspect: number) {
  const { height } = room
  const { sides } = roomOutline(room)
  const { from, to, inward } = sides[index % sides.length]!
  const side = {
    at: [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2],
    inward,
    span: Math.hypot(to[0] - from[0], to[1] - from[1]),
  } as const
  const tan = Math.tan((fovDegrees * Math.PI) / 360)
  // Step back as far as a chimney breast comes forward, or its top would be out of frame.
  const forward = Math.max(
    0,
    ...(room.shape?.features ?? [])
      .filter((one) => one.wall === sides[index % sides.length]!.id && one.kind === 'chimney')
      .map((one) => one.depth),
  )
  const distance = Math.max(height / 2 / tan, side.span / 2 / (tan * aspect)) * 1.15 + forward
  const target = { x: side.at[0], y: height * 0.5, z: side.at[1] }
  return {
    target,
    position: {
      x: target.x + side.inward[0] * distance,
      y: target.y + distance * 0.04,
      z: target.z + side.inward[1] * distance,
    },
    distance,
  }
}

// Straight down on the floor, or up at the ceiling from near the floor with a lens wide enough for all of it.
export function surfaceView(
  room: RoomInfo,
  surface: 'floor' | 'ceiling',
  fovDegrees: number,
  aspect: number,
) {
  const { width, length, height } = room
  if (surface === 'floor') {
    const tan = Math.tan((fovDegrees * Math.PI) / 360)
    const distance = Math.max(length / 2 / tan, width / 2 / (tan * aspect)) * 1.15
    return {
      target: { x: 0, y: 0, z: 0 },
      position: { x: 0, y: distance, z: distance * 0.04 },
      fov: fovDegrees,
    }
  }
  const eyeHeight = Math.min(0.25, height / 4)
  const tilt = 0.2
  const distance = (height - eyeHeight) / Math.cos(tilt)
  const reach = Math.max(length / 2 / distance, width / 2 / (distance * aspect)) * 1.1
  const fov = Math.min(100, Math.max(40, (2 * Math.atan(reach) * 180) / Math.PI))
  return {
    target: { x: 0, y: height, z: 0 },
    position: { x: 0, y: eyeHeight, z: distance * Math.sin(tilt) },
    fov,
  }
}
