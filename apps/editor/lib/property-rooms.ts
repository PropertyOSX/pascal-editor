import { z } from 'zod'
import { MAX_ROOMS_PER_PROPERTY, propertyName } from './property-admin'

const dimension = z.number().finite().positive()
export const propertyInput = z.object({
  name: propertyName.optional(),
  rooms: z
    .array(z.object({ width: dimension, length: dimension, height: dimension }))
    .min(1)
    .max(MAX_ROOMS_PER_PROPERTY),
})
export const roomInfo = z.object({
  width: dimension,
  length: dimension,
  height: dimension,
  number: z.number().int().positive(),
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

// Square-on to one wall (0 north, 1 east, 2 south, 3 west), from the room side, whole wall in frame.
export function wallView(room: RoomInfo, index: number, fovDegrees: number, aspect: number) {
  const { width, length, height } = room
  const sides = [
    { at: [0, -length / 2], inward: [0, 1], span: width },
    { at: [width / 2, 0], inward: [-1, 0], span: length },
    { at: [0, length / 2], inward: [0, -1], span: width },
    { at: [-width / 2, 0], inward: [1, 0], span: length },
  ] as const
  const side = sides[index % 4]!
  const tan = Math.tan((fovDegrees * Math.PI) / 360)
  const distance = Math.max(height / 2 / tan, side.span / 2 / (tan * aspect)) * 1.15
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
