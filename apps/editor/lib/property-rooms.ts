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

export function cameraBox({ width, length, height }: RoomInfo) {
  const margin = Math.min(0.16, width / 5, length / 5, height / 5)
  const eye = 0.05 + Math.min(1.6, height * 0.7)
  return { x: width / 2 - margin, z: length / 2 - margin, eye, margin }
}

// Applied after Pascal's controls and any focus request, before the frame renders.
export function containEye(
  position: { x: number; y: number; z: number },
  box: ReturnType<typeof cameraBox>,
) {
  position.x = Math.max(-box.x, Math.min(box.x, position.x))
  position.y = box.eye
  position.z = Math.max(-box.z, Math.min(box.z, position.z))
}
