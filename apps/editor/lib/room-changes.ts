import {
  type AnyNode,
  type AnyNodeId,
  runAsSingleSceneHistoryStep,
  runWithoutNodeWriteLock,
  useScene,
} from '@pascal-app/core'
import type { RoomDesign } from './auto-room'
import { fitDesign } from './design-fit'
import type { RoomWall } from './design-on-wall'
import type { RoomInfo } from './property-rooms'
import { designRefOf, type ReadyDesign } from './ready-design'
import { finishWrites } from './room-finishes'
import type { NodeWrite } from './room-resize'

type Change = { create?: AnyNode[]; update?: NodeWrite[]; remove?: string[] }

/** One undo step. Designs are made to fit, so only these writes may move or change one. */
function write({ create = [], update = [], remove = [] }: Change) {
  runAsSingleSceneHistoryStep(useScene, () =>
    runWithoutNodeWriteLock(() =>
      useScene.getState().applyNodeChanges({
        create: create.map((node) => ({ node, parentId: node.parentId as AnyNodeId })),
        update: update as { id: AnyNodeId; data: Partial<AnyNode> }[],
        delete: remove as AnyNodeId[],
      }),
    ),
  )
}

/** The same design already on this wall, which a new one takes the place of. */
export const placedOn = (
  nodes: Readonly<Record<string, AnyNode | undefined>>,
  design: ReadyDesign,
  wall: RoomWall,
) =>
  Object.values(nodes).find(
    (node) =>
      node?.type === 'procedural-item' &&
      node.wallId === wall.id &&
      designRefOf(node)?.id === design.id,
  )

/** Put a ready-made design on a wall, made to fit it; the reason when it cannot be. */
export function putReadyDesign(
  design: ReadyDesign,
  wall: RoomWall,
  room: RoomInfo,
  slots: Record<string, string>,
): string | null {
  const { nodes, readOnly } = useScene.getState()
  if (readOnly) return 'This room can only be looked at.'
  const old = placedOn(nodes, design, wall)
  const fit = fitDesign({
    design,
    wall,
    room,
    nodes,
    slots,
    replacing: old && { id: old.id },
  })
  if (!fit.ok) return fit.reason
  write({ create: [fit.node as AnyNode], remove: old ? [old.id] : [] })
  return null
}

/** Put a planned room in: its furniture and its finishes together, so one undo takes it all out. */
export function applyRoomDesign(room: RoomInfo, planned: RoomDesign) {
  const { nodes, readOnly } = useScene.getState()
  if (readOnly) return
  write({
    create: planned.items.map((one) => one.node),
    update: finishWrites(nodes, room, planned.finishes),
  })
}
