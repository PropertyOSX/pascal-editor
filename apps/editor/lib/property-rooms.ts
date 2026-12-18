import { z } from 'zod'

const dimension = z.number().finite().positive()
export const propertyInput = z.object({
  height: dimension,
  rooms: z
    .array(z.object({ width: dimension, length: dimension }))
    .min(1)
    .max(100),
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
