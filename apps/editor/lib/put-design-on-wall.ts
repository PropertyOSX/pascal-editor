import {
  type AnyNodeId,
  generateId,
  generateSceneMaterialId,
  type SceneMaterial,
  type SceneMaterialId,
  toSceneMaterialRef,
  useScene,
  type WallFaceRegion,
} from '@pascal-app/core'
import { type Area, areaBounds, designMaterial, type RoomWall, roomWalls } from './design-on-wall'
import type { DesignStyle } from './maker-layout'
import type { RoomInfo } from './property-rooms'

const DESIGN_URL = '/api/designs/'

/** The room's walls as they stand now. */
export function currentWalls(room: RoomInfo): RoomWall[] {
  return roomWalls(useScene.getState().nodes, room)
}

const isDesign = (material: SceneMaterial | undefined) =>
  String(material?.material.texture?.url ?? '').startsWith(DESIGN_URL)

/** Put a finished design on a wall, in place of any earlier design it would overlap. One undo step. */
export function putDesignOnWall(
  wall: RoomWall,
  area: Area,
  design: { id: string; name: string },
  style: DesignStyle,
) {
  const bounds = areaBounds(wall, area)
  const id = generateSceneMaterialId()
  const material: SceneMaterial = {
    id,
    name: design.name,
    material: designMaterial(wall, area, design.id, style),
  }
  useScene.setState((state) => {
    const node = state.nodes[wall.id as AnyNodeId]
    if (state.readOnly || node?.type !== 'wall') return state
    const replaced = (region: WallFaceRegion) =>
      region.face === wall.face &&
      isDesign(state.materials[region.finish.replace(/^scene:/, '') as SceneMaterialId]) &&
      Math.min(region.u1 ?? 99, bounds.u1) - Math.max(region.u0 ?? 0, bounds.u0) > 0.001 &&
      Math.min(region.v1 ?? 99, bounds.v1) - Math.max(region.v0 ?? 0, bounds.v0) > 0.001
    const region: WallFaceRegion = {
      id: generateId('region'),
      face: wall.face,
      ...bounds,
      finish: toSceneMaterialRef(id),
    }
    return {
      materials: { ...state.materials, [id]: material },
      nodes: {
        ...state.nodes,
        [wall.id]: {
          ...node,
          faceRegions: [...(node.faceRegions ?? []).filter((old) => !replaced(old)), region],
        },
      },
    }
  })
  useScene.getState().markDirty(wall.id as AnyNodeId)
}

/** Take this design off every wall of the room. */
export function takeDesignOffWalls(designId: string) {
  const changed: string[] = []
  useScene.setState((state) => {
    if (state.readOnly) return state
    const nodes = { ...state.nodes }
    for (const node of Object.values(state.nodes)) {
      if (node?.type !== 'wall' || !node.faceRegions?.length) continue
      const kept = node.faceRegions.filter((region) => {
        const found = state.materials[region.finish.replace(/^scene:/, '') as SceneMaterialId]
        return !String(found?.material.texture?.url ?? '').startsWith(`${DESIGN_URL}${designId}/`)
      })
      if (kept.length === node.faceRegions.length) continue
      nodes[node.id] = { ...node, faceRegions: kept }
      changed.push(node.id)
    }
    return changed.length ? { nodes } : state
  })
  for (const id of changed) useScene.getState().markDirty(id as AnyNodeId)
  return changed.length > 0
}
