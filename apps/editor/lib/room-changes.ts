import {
  type AnyNode,
  type AnyNodeId,
  runAsSingleSceneHistoryStep,
  runWithoutNodeWriteLock,
  useScene,
} from '@pascal-app/core'
import type { RoomWall } from './artwork-on-wall'
import type { RoomDesign } from './auto-room'
import { type FittedFeature, featureRefOf } from './feature'
import { fitFeature } from './feature-fit'
import type { RoomInfo } from './property-rooms'
import { finishWrites } from './room-finishes'
import type { NodeWrite } from './room-resize'

type Change = { create?: AnyNode[]; update?: NodeWrite[]; remove?: string[] }

/** One undo step. Features are made to fit, so only these writes may move or change one. */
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

/** The same feature already on this wall, which a new one takes the place of. */
export const placedOn = (
  nodes: Readonly<Record<string, AnyNode | undefined>>,
  feature: FittedFeature,
  wall: RoomWall,
) =>
  Object.values(nodes).find(
    (node) =>
      node?.type === 'procedural-item' &&
      node.wallId === wall.id &&
      featureRefOf(node)?.id === feature.id,
  )

/** Put a feature on a wall, made to fit it; the reason when it cannot be. */
export function putFeature(
  feature: FittedFeature,
  wall: RoomWall,
  room: RoomInfo,
  slots: Record<string, string>,
): string | null {
  const { nodes, readOnly } = useScene.getState()
  if (readOnly) return 'This room can only be looked at.'
  const old = placedOn(nodes, feature, wall)
  const fit = fitFeature({
    feature,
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

/** Put a planned room in: its feature, furniture and finishes together, so one undo takes it all out. */
export function applyRoomDesign(room: RoomInfo, planned: RoomDesign) {
  const { nodes, readOnly } = useScene.getState()
  if (readOnly) return
  write({
    create: [
      ...(planned.feature ? [planned.feature.node as AnyNode] : []),
      ...planned.items.map((one) => one.node),
    ],
    update: finishWrites(nodes, room, planned.finishes),
  })
}
