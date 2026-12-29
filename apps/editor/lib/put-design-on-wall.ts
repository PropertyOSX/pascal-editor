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
import {
  type Area,
  areaBounds,
  boundsArea,
  designMaterial,
  type RoomWall,
  roomWalls,
} from './design-on-wall'
import { DESIGN_STYLES, type DesignStyle } from './maker-layout'
import type { RoomInfo } from './property-rooms'

const DESIGN_URL = '/api/designs/'

/** The room's walls as they stand now. */
export function currentWalls(room: RoomInfo): RoomWall[] {
  return roomWalls(useScene.getState().nodes, room)
}

const isDesign = (material: SceneMaterial | undefined) =>
  String(material?.material.texture?.url ?? '').startsWith(DESIGN_URL)

/** One design where it is on a wall of the room. */
export type PlacedDesign = { wallId: string; regionId: string }

const materialOf = (region: WallFaceRegion) =>
  region.finish.replace(/^scene:/, '') as SceneMaterialId

export type DesignOnWall = PlacedDesign & {
  wall: RoomWall
  area: Area
  designId: string
  style: DesignStyle
}

/** Every design on the walls of the room. */
export function placedDesigns(walls: readonly RoomWall[]): DesignOnWall[] {
  const { nodes, materials } = useScene.getState()
  return walls.flatMap((wall) => {
    const node = nodes[wall.id as AnyNodeId]
    if (node?.type !== 'wall') return []
    return (node.faceRegions ?? []).flatMap((region): DesignOnWall[] => {
      if (region.face !== wall.face) return []
      const url = String(materials[materialOf(region)]?.material.texture?.url ?? '')
      const [, designId, made] = /^\/api\/designs\/([^/]+)\/preview-([a-z]+)\.jpg/.exec(url) ?? []
      const style = DESIGN_STYLES.find((one) => one.id === made)?.id
      if (!designId || !style) return []
      return [
        {
          wallId: wall.id,
          regionId: region.id,
          wall,
          area: boundsArea(wall, region),
          designId,
          style,
        },
      ]
    })
  })
}

/** Move a design to another place on its wall, or to another wall. One undo step. */
export function moveDesign(design: DesignOnWall, wall: RoomWall, area: Area) {
  let moved = false
  useScene.setState((state) => {
    const from = state.nodes[design.wallId as AnyNodeId]
    const to = state.nodes[wall.id as AnyNodeId]
    if (state.readOnly || from?.type !== 'wall' || to?.type !== 'wall') return state
    const region = from.faceRegions?.find((one) => one.id === design.regionId)
    const material = region && state.materials[materialOf(region)]
    if (!region || !material) return state
    moved = true
    const rest = from.faceRegions!.filter((one) => one !== region)
    const others = from === to ? rest : (to.faceRegions ?? [])
    const placed = { ...region, face: wall.face, ...areaBounds(wall, area) }
    return {
      materials: {
        ...state.materials,
        [material.id]: {
          ...material,
          material: designMaterial(wall, area, design.designId, design.style),
        },
      },
      nodes: {
        ...state.nodes,
        [from.id]: { ...from, faceRegions: rest },
        [to.id]: { ...to, faceRegions: [...others, placed] },
      },
    }
  })
  if (!moved) return false
  for (const id of new Set([design.wallId, wall.id])) useScene.getState().markDirty(id as AnyNodeId)
  return true
}

/** Put a finished design on a wall, in place of any earlier design it would overlap. One undo step. */
export function putDesignOnWall(
  wall: RoomWall,
  area: Area,
  design: { id: string; name: string },
  style: DesignStyle,
  /** A design this one was made to take over from, wherever it is. */
  insteadOf?: PlacedDesign,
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
    const old = insteadOf && state.nodes[insteadOf.wallId as AnyNodeId]
    const without =
      old?.type === 'wall' && old.id !== wall.id
        ? {
            [old.id]: {
              ...old,
              faceRegions: old.faceRegions?.filter((one) => one.id !== insteadOf!.regionId),
            },
          }
        : {}
    const replaced = (region: WallFaceRegion) =>
      region.id === insteadOf?.regionId ||
      (region.face === wall.face &&
        isDesign(state.materials[materialOf(region)]) &&
        Math.min(region.u1 ?? 99, bounds.u1) - Math.max(region.u0 ?? 0, bounds.u0) > 0.001 &&
        Math.min(region.v1 ?? 99, bounds.v1) - Math.max(region.v0 ?? 0, bounds.v0) > 0.001)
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
        ...without,
        [wall.id]: {
          ...node,
          faceRegions: [...(node.faceRegions ?? []).filter((old) => !replaced(old)), region],
        },
      },
    }
  })
  useScene.getState().markDirty(wall.id as AnyNodeId)
  if (insteadOf) useScene.getState().markDirty(insteadOf.wallId as AnyNodeId)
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
