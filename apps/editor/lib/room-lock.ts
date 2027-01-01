import type { NodeWriteLock } from '@pascal-app/core'
import { designRefOf } from './ready-design'
import { partKeyOf } from './room-parts'

// The customer's room keeps its shape: its walls, the storey height and the number of walls are
// changed only by the "Room shape and size" form, which lifts this lock for its own write.
// Pictures, shelves and lights move only through the navigation panel's buttons, which lift the
// lock the same way. Furniture on the floor can be dragged; `FloorKeeper` keeps it inside the room.
const LOCKED_FIELDS: Record<string, readonly string[]> = {
  wall: ['start', 'end', 'curveOffset', 'height', 'topProfile'],
  level: ['height'],
}

// A customer's room is one level with its own walls: none of these is added or removed by hand.
const FIXED_KINDS = new Set(['wall', 'level'])
const isFixed = (node: { type: string; metadata?: unknown }) =>
  FIXED_KINDS.has(node.type) || partKeyOf(node) !== null

// Slopes and dormers take paint and nothing else; the windows in them not even that.
function lockedPart(node: { metadata?: unknown }) {
  const key = partKeyOf(node)
  if (!key) return null
  const shape = ['position', 'rotation', 'topology', 'polygon', 'metadata', 'supportSlabId']
  return key.startsWith('window-') ? [...shape, 'slots'] : shape
}

// Pictures, shelves and lights move only through the same buttons. A copy still being placed is
// left alone so Pascal can finish putting it on its wall or ceiling.
const HUNG_ITEM_FIELDS = ['position', 'rotation', 'wallId', 'wallT', 'side'] as const

// A ready-made design is made to fit its wall, in the finishes it is sold in: it is changed only by making it again.
const DESIGN_FIELDS = [
  'position',
  'rotation',
  'parentId',
  'wallId',
  'side',
  'recipe',
  'parameters',
  'slots',
  'metadata',
] as const

export function isSettledHungItem(node: { type: string }) {
  const item = node as {
    asset?: { attachTo?: string }
    metadata?: { isTransient?: boolean } | null
  }
  if (designRefOf(node)) return !item.metadata?.isTransient
  return node.type === 'item' && !!item.asset?.attachTo && !item.metadata?.isTransient
}

export const CUSTOMER_ROOM_LOCK: NodeWriteLock = {
  lockedFields: (node) =>
    designRefOf(node)
      ? DESIGN_FIELDS
      : isSettledHungItem(node)
        ? HUNG_ITEM_FIELDS
        : (lockedPart(node) ?? LOCKED_FIELDS[node.type] ?? []),
  canCreate: (node) => !isFixed(node),
  canDelete: (node) => !isFixed(node),
}
