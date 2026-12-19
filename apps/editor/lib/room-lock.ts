import type { NodeWriteLock } from '@pascal-app/core'

// The customer's room keeps its shape: its walls, the storey height and the number of walls are
// changed only by the "Edit room dimensions" form, which lifts this lock for its own write.
// Furniture standing on the floor moves only through the navigation panel's sliders, which lift it
// the same way, so dragging, the move tool and the rotate key all do nothing.
const LOCKED_FIELDS: Record<string, readonly string[]> = {
  wall: ['start', 'end', 'curveOffset', 'height'],
  level: ['height'],
}

// A customer's room is one level with its four walls: none of these is added or removed by hand.
const FIXED_KINDS = new Set(['wall', 'level'])

const FLOOR_ITEM_FIELDS = ['position', 'rotation', 'surfaceBinding', 'surfaceRotation'] as const

// Pictures, shelves and lights move only through the same buttons. A copy still being placed is
// left alone so Pascal can finish putting it on its wall or ceiling.
const HUNG_ITEM_FIELDS = ['position', 'rotation', 'wallId', 'wallT', 'side'] as const

function isFloorItem(node: { type: string }) {
  return node.type === 'item' && !(node as { asset?: { attachTo?: string } }).asset?.attachTo
}

export function isSettledHungItem(node: { type: string }) {
  const item = node as {
    asset?: { attachTo?: string }
    metadata?: { isTransient?: boolean } | null
  }
  return node.type === 'item' && !!item.asset?.attachTo && !item.metadata?.isTransient
}

export const CUSTOMER_ROOM_LOCK: NodeWriteLock = {
  lockedFields: (node) =>
    isFloorItem(node)
      ? FLOOR_ITEM_FIELDS
      : isSettledHungItem(node)
        ? HUNG_ITEM_FIELDS
        : (LOCKED_FIELDS[node.type] ?? []),
  canCreate: (node) => !FIXED_KINDS.has(node.type),
  canDelete: (node) => !FIXED_KINDS.has(node.type),
}
