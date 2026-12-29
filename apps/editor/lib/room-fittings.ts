import { z } from 'zod'
import { headroomOver, type LoftRoom } from './room-loft'
import { roomOutline } from './room-shape'

// Doors and windows a new room starts with, by the wall face they are in. Once the room is made they are
// ordinary Pascal doors and windows.

export const MAX_FITTINGS = 20
const metres = z.number().finite().positive().max(20)
const fromZero = z.number().finite().min(0).max(50)
export const roomFitting = z.object({
  kind: z.enum(['door', 'window', 'opening']),
  /** A `RoomFace` key. */
  face: z.string().max(40),
  /** Distance from the left end of that face, facing it from inside. */
  from: fromZero,
  width: metres,
  height: metres,
  /** Height above the finished floor where it starts. */
  sill: fromZero,
})
export type Fitting = z.infer<typeof roomFitting>

const EPS = 1e-6

/** What is wrong with a room's doors and windows, or null when they all fit. */
export function fittingProblem(room: LoftRoom, fittings: readonly Fitting[]): string | null {
  const { faces } = roomOutline(room)
  for (const [i, one] of fittings.entries()) {
    const what = one.kind === 'window' ? 'window' : 'door'
    const face = faces.find((other) => other.key === one.face)
    if (!face) return `A ${what} is on a wall that is not there.`
    const end = one.from + one.width
    if (one.width < 0.2 || one.height < 0.2) return `A ${what} is too small.`
    if (end > face.length + EPS) return `A ${what} is wider than ${face.name}.`
    if (one.sill + one.height > headroomOver(room, face.from, face.to, one.from, end) + EPS)
      return `A ${what} on ${face.name} goes above the ceiling.`
    const clash = fittings
      .slice(0, i)
      .some(
        (other) =>
          other.face === one.face &&
          other.from < end - EPS &&
          one.from < other.from + other.width - EPS &&
          other.sill < one.sill + one.height - EPS &&
          one.sill < other.sill + other.height - EPS,
      )
    if (clash) return `Two doors or windows on ${face.name} are in the same place.`
  }
  return null
}
