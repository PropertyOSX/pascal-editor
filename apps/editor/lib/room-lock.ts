import type { NodeWriteLock } from '@pascal-app/core'

// The customer's room keeps its shape: its walls, the storey height and the number of walls are
// changed only by the "Edit room dimensions" form, which lifts this lock for its own write.
// Furniture standing on the floor moves only through the navigation panel's sliders, which lift it
// the same way, so dragging, the move tool and the rotate key all do nothing.
const LOCKED_FIELDS: Record<string, readonly string[]> = {
  wall: ['start', 'end', 'curveOffset', 'height'],
  level: ['height'],
}

const FLOOR_ITEM_FIELDS = ['position', 'rotation'] as const

function isFloorItem(node: { type: string }) {
  return node.type === 'item' && !(node as { asset?: { attachTo?: string } }).asset?.attachTo
}

export const CUSTOMER_ROOM_LOCK: NodeWriteLock = {
  lockedFields: (node) =>
    isFloorItem(node) ? FLOOR_ITEM_FIELDS : (LOCKED_FIELDS[node.type] ?? []),
  canCreate: (node) => node.type !== 'wall',
  canDelete: (node) => node.type !== 'wall',
}
