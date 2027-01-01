import { BARE_PLASTER } from './room-parts'

type Json = Record<string, unknown>
type Graph = { nodes: Record<string, Json>; rootNodeIds: string[] } & Json

const WALL_FINISH_FIELDS = [
  'material',
  'materialPreset',
  'interiorMaterial',
  'interiorMaterialPreset',
  'exteriorMaterial',
  'exteriorMaterialPreset',
  'slots',
  'legacyFaceMaterials',
  'faceRegions',
  'finishScripts',
]
const SURFACE_FINISH_FIELDS = ['material', 'materialPreset', 'slots', 'regions']

// New rooms start with a real wood floor, not Pascal's flat default colour; a reset puts it back.
export const STARTER_FLOOR = 'library:wood-hungarianparquet10'

const without = (node: Json, fields: string[]): Json =>
  Object.fromEntries(Object.entries(node).filter(([key]) => !fields.includes(key)))

function clearZone(zone: Json): Json {
  const floor = zone.floor as Json | undefined
  const ceiling = zone.ceiling as Json | undefined
  const next: Json = { ...zone }
  if (floor) next.floor = without(floor, ['finish', 'regions', 'script'])
  if (ceiling) next.ceiling = without(ceiling, ['regions'])
  return next
}

/**
 * The room as it was when it was first set up: everything placed in it is removed and every
 * paint or finish on its walls, floor and ceiling is cleared. Walls, doors, windows, the
 * dimensions and the room's structure are kept as they are.
 */
export function resetRoomGraph<G extends { nodes: object }>(scene: G): G {
  const graph = scene as unknown as Graph
  const removed = new Set<string>()
  const remove = (id: string) => {
    if (removed.has(id)) return
    removed.add(id)
    const children = graph.nodes[id]?.children
    if (Array.isArray(children)) for (const child of children) remove(String(child))
  }
  for (const [id, node] of Object.entries(graph.nodes))
    if (node.type === 'item' || node.type === 'procedural-item') remove(id)

  const nodes: Record<string, Json> = {}
  for (const [id, node] of Object.entries(graph.nodes)) {
    if (removed.has(id)) continue
    let next: Json = node
    if (node.type === 'wall') next = without(node, WALL_FINISH_FIELDS)
    else if (node.type === 'slab')
      next = { ...without(node, SURFACE_FINISH_FIELDS), slots: { surface: STARTER_FLOOR } }
    else if (node.type === 'ceiling') next = without(node, SURFACE_FINISH_FIELDS)
    else if (node.type === 'block') {
      // The frames and glass of its windows are not paint anyone chose.
      const slots = (node.slots ?? {}) as Json
      const bare = Object.keys(slots).filter((slot) => slot === 'body' || slot === 'ceiling')
      next = {
        ...node,
        slots: { ...slots, ...Object.fromEntries(bare.map((slot) => [slot, BARE_PLASTER])) },
      }
    } else if (node.type === 'zone') next = clearZone(node)
    if (Array.isArray(next.children))
      next = { ...next, children: next.children.filter((child) => !removed.has(String(child))) }
    nodes[id] = next
  }
  return { ...graph, nodes } as unknown as G
}
