import type { NodeWriteLock } from '@pascal-app/core'

// The customer's room keeps its shape: its walls, the storey height and the number of walls are
// changed only by the "Edit room dimensions" form, which lifts this lock for its own write.
const LOCKED_FIELDS: Record<string, readonly string[]> = {
  wall: ['start', 'end', 'curveOffset', 'height'],
  level: ['height'],
}

export const CUSTOMER_ROOM_LOCK: NodeWriteLock = {
  lockedFields: (node) => LOCKED_FIELDS[node.type] ?? [],
  canCreate: (node) => node.type !== 'wall',
  canDelete: (node) => node.type !== 'wall',
}
