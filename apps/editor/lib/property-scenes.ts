import { randomUUID } from 'node:crypto'
import {
  type AnyNode,
  type AnyNodeId,
  BlockNode,
  BuildingNode,
  FloorOpeningNode,
  generateId,
  LevelNode,
  SiteNode,
  SlabNode,
  WallNode,
} from '@pascal-app/core/schema'
import { reconcileLevelStructure } from '@pascal-app/core/structure-kernel'
import type { SceneOperations } from '@pascal-app/mcp/operations'
import { apiGraphSchema } from './graph-schema'
import { propertyInput, type RoomInfo, roomInfo } from './property-rooms'
import { loftProblem } from './room-loft'
import { planParts, wallTopProfile } from './room-parts'
import { STARTER_FLOOR } from './room-reset'
import { shapeProblem, wallLines } from './room-shape'

const WALL_THICKNESS = 0.1

export function blankRoom(input: RoomInfo) {
  const info = roomInfo.parse(input)
  const problem = shapeProblem(info) ?? loftProblem(info)
  if (problem) throw Error(problem)
  const site = SiteNode.parse({ metadata: { propertyRoom: info } })
  const building = BuildingNode.parse({ parentId: site.id })
  // Storey plane = clear height + walking surface + Pascal's 10 mm ceiling clearance.
  const plane = info.height + SlabNode.shape.elevation.parse(undefined) + 0.01
  const level = LevelNode.parse({ parentId: building.id, height: plane })
  site.children = [building.id]
  building.children = [level.id]
  building.groundLevelId = level.id
  const walls = wallLines(info, WALL_THICKNESS).map(({ face, start, end }) =>
    WallNode.parse({
      parentId: level.id,
      name: face.name,
      metadata: { roomFace: face.key },
      start,
      end,
      thickness: WALL_THICKNESS,
      height: plane,
      topProfile: wallTopProfile(info, face, start, end),
    }),
  )
  const parts = planParts({}, level.id, info, generateId).create.map((part) =>
    part.type === 'block' ? BlockNode.parse(part) : FloorOpeningNode.parse(part),
  )
  level.children = [...walls, ...parts].map((one) => one.id) as typeof level.children
  const nodes: Record<AnyNodeId, AnyNode> = Object.fromEntries(
    [site, building, level, ...walls, ...parts].map((n) => [n.id, n]),
  )

  const result = reconcileLevelStructure({ nodes, levelId: level.id, mintId: generateId })
  for (const patch of result.patches) {
    if (patch.op === 'create') {
      const node = patch.node
      nodes[node.id] = node
      const childId = node.id as (typeof level.children)[number]
      if (node.parentId === level.id && !level.children.includes(childId))
        level.children.push(childId)
      if (node.type === 'zone') node.name = `Room ${info.number}`
      if (node.type === 'slab') node.slots = { ...node.slots, surface: STARTER_FLOOR }
    } else if (patch.op === 'update') {
      Object.assign(nodes[patch.id]!, patch.data)
    } else throw Error('Unexpected removal in a blank room')
  }
  const graph = { nodes, rootNodeIds: [site.id] }
  const kinds = new Set(Object.values(graph.nodes).map((node) => node.type))
  if (
    !kinds.has('zone') ||
    !kinds.has('slab') ||
    !(kinds.has('ceiling') || info.shape?.slopes?.length)
  )
    throw Error('Pascal could not enclose that room. Check dimensions.')
  apiGraphSchema.parse(graph)
  return graph
}

export async function saveProperty(
  ops: Pick<SceneOperations, 'saveScene' | 'deleteStoredScene'>,
  raw: unknown,
  ownerId: string | null,
) {
  const input = propertyInput.parse(raw)
  const projectId = `property-${randomUUID()}`
  const saved: { id: string; version: number }[] = []
  try {
    for (const [i, room] of input.rooms.entries()) {
      const graph = blankRoom({ ...room, number: i + 1 })
      const meta = await ops.saveScene({ name: `Room ${i + 1}`, projectId, ownerId, graph })
      saved.push({ id: meta.id, version: meta.version })
    }
    return projectId
  } catch (error) {
    const failures: unknown[] = []
    for (const { id, version } of saved) {
      try {
        await ops.deleteStoredScene(id, { expectedVersion: version })
      } catch (failure) {
        failures.push(failure)
      }
    }
    if (failures.length)
      throw new AggregateError([error, ...failures], `Incomplete rollback for ${projectId}`)
    throw error
  }
}
