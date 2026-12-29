import { randomUUID } from 'node:crypto'
import {
  type AnyNode,
  type AnyNodeId,
  BlockNode,
  BuildingNode,
  DoorNode,
  FloorOpeningNode,
  generateId,
  LevelNode,
  SiteNode,
  SlabNode,
  WallNode,
  WindowNode,
} from '@pascal-app/core/schema'
import { reconcileLevelStructure } from '@pascal-app/core/structure-kernel'
import type { SceneOperations } from '@pascal-app/mcp/operations'
import { apiGraphSchema } from './graph-schema'
import { newRoom, propertyInput, type RoomInfo, roomInfo } from './property-rooms'
import { type Fitting, fittingProblem } from './room-fittings'
import { loftProblem } from './room-loft'
import { planParts, wallTopProfile } from './room-parts'
import { STARTER_FLOOR } from './room-reset'
import { shapeProblem, wallLines } from './room-shape'

const WALL_THICKNESS = 0.1

export function blankRoom(input: RoomInfo, fittings: readonly Fitting[] = []) {
  const info = roomInfo.parse(input)
  const problem = shapeProblem(info) ?? loftProblem(info) ?? fittingProblem(info, fittings)
  if (problem) throw Error(problem)
  const site = SiteNode.parse({ metadata: { propertyRoom: info } })
  const building = BuildingNode.parse({ parentId: site.id })
  // Storey plane = clear height + walking surface + Pascal's 10 mm ceiling clearance.
  const floor = SlabNode.shape.elevation.parse(undefined)
  const plane = info.height + floor + 0.01
  const level = LevelNode.parse({ parentId: building.id, height: plane })
  site.children = [building.id]
  building.children = [level.id]
  building.groundLevelId = level.id
  const lines = wallLines(info, WALL_THICKNESS)
  const walls = lines.map(({ face, start, end }) =>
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
  const holes = fittings.map((one) => {
    const index = lines.findIndex(({ face }) => face.key === one.face)
    const { face, start } = lines[index]!
    const wall = walls[index]!
    // Along the wall's own line, which starts outside the corner the face starts at.
    const [dx, dz] = [0, 1].map((k) => (face.to[k]! - face.from[k]!) / face.length) as [
      number,
      number,
    ]
    const lead = (face.from[0] - start[0]) * dx + (face.from[1] - start[1]) * dz
    const along = lead + one.from + one.width / 2
    const base = { parentId: wall.id, wallId: wall.id, side: 'front', width: one.width } as const
    // Pascal stands a door on the level itself; a window's height is measured from there too.
    const node =
      one.kind === 'window'
        ? WindowNode.parse({
            ...base,
            height: one.height,
            position: [along, floor + one.sill + one.height / 2, 0],
          })
        : DoorNode.parse({
            ...base,
            height: one.height,
            openingKind: one.kind,
            position: [along, (one.sill ? floor + one.sill : 0) + one.height / 2, 0],
          })
    wall.children.push(node.id as never)
    return node
  })
  const parts = planParts({}, level.id, info, generateId).create.map((part) =>
    part.type === 'block' ? BlockNode.parse(part) : FloorOpeningNode.parse(part),
  )
  level.children = [...walls, ...parts].map((one) => one.id) as typeof level.children
  const nodes: Record<AnyNodeId, AnyNode> = Object.fromEntries(
    [site, building, level, ...walls, ...holes, ...parts].map((n) => [n.id, n]),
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

export function saveRoom(
  ops: Pick<SceneOperations, 'saveScene'>,
  raw: unknown,
  projectId: string,
  number: number,
  ownerId: string | null,
) {
  const { name = `Room ${number}`, fittings, ...room } = newRoom.parse(raw)
  return ops.saveScene({
    name,
    projectId,
    ownerId,
    graph: blankRoom({ ...room, number }, fittings),
  })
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
      const meta = await saveRoom(ops, room, projectId, i + 1, ownerId)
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
