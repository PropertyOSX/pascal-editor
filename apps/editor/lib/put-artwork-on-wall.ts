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
  artworkMaterial,
  boundsArea,
  type RoomWall,
  roomWalls,
} from './artwork-on-wall'
import { ARTWORK_STYLES, type ArtworkStyle } from './maker-layout'
import type { RoomInfo } from './property-rooms'

const ARTWORK_URL = '/api/designs/'

/** The room's walls as they stand now. */
export function currentWalls(room: RoomInfo): RoomWall[] {
  return roomWalls(useScene.getState().nodes, room)
}

const isArtwork = (material: SceneMaterial | undefined) =>
  String(material?.material.texture?.url ?? '').startsWith(ARTWORK_URL)

/** One artwork where it is on a wall of the room. */
export type PlacedArtwork = { wallId: string; regionId: string }

const materialOf = (region: WallFaceRegion) =>
  region.finish.replace(/^scene:/, '') as SceneMaterialId

export type ArtworkOnWall = PlacedArtwork & {
  wall: RoomWall
  area: Area
  artworkId: string
  style: ArtworkStyle
}

/** Every artwork on the walls of the room. */
export function placedArtworks(walls: readonly RoomWall[]): ArtworkOnWall[] {
  const { nodes, materials } = useScene.getState()
  return walls.flatMap((wall) => {
    const node = nodes[wall.id as AnyNodeId]
    if (node?.type !== 'wall') return []
    return (node.faceRegions ?? []).flatMap((region): ArtworkOnWall[] => {
      if (region.face !== wall.face) return []
      const url = String(materials[materialOf(region)]?.material.texture?.url ?? '')
      const [, artworkId, made] = /^\/api\/designs\/([^/]+)\/preview-([a-z]+)\.jpg/.exec(url) ?? []
      const style = ARTWORK_STYLES.find((one) => one.id === made)?.id
      if (!artworkId || !style) return []
      return [
        {
          wallId: wall.id,
          regionId: region.id,
          wall,
          area: boundsArea(wall, region),
          artworkId,
          style,
        },
      ]
    })
  })
}

/** Move an artwork to another place on its wall, or to another wall. One undo step. */
export function moveArtwork(artwork: ArtworkOnWall, wall: RoomWall, area: Area) {
  let moved = false
  useScene.setState((state) => {
    const from = state.nodes[artwork.wallId as AnyNodeId]
    const to = state.nodes[wall.id as AnyNodeId]
    if (state.readOnly || from?.type !== 'wall' || to?.type !== 'wall') return state
    const region = from.faceRegions?.find((one) => one.id === artwork.regionId)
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
          material: artworkMaterial(wall, area, artwork.artworkId, artwork.style),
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
  for (const id of new Set([artwork.wallId, wall.id]))
    useScene.getState().markDirty(id as AnyNodeId)
  return true
}

/** Put a finished artwork on a wall, in place of any earlier artwork it would overlap. One undo step. */
export function putArtworkOnWall(
  wall: RoomWall,
  area: Area,
  artwork: { id: string; name: string },
  style: ArtworkStyle,
  /** An artwork this one was made to take over from, wherever it is. */
  insteadOf?: PlacedArtwork,
) {
  const bounds = areaBounds(wall, area)
  const id = generateSceneMaterialId()
  const material: SceneMaterial = {
    id,
    name: artwork.name,
    material: artworkMaterial(wall, area, artwork.id, style),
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
        isArtwork(state.materials[materialOf(region)]) &&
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

/** Take this artwork off every wall of the room. */
export function takeArtworkOffWalls(artworkId: string) {
  const changed: string[] = []
  useScene.setState((state) => {
    if (state.readOnly) return state
    const nodes = { ...state.nodes }
    for (const node of Object.values(state.nodes)) {
      if (node?.type !== 'wall' || !node.faceRegions?.length) continue
      const kept = node.faceRegions.filter((region) => {
        const found = state.materials[region.finish.replace(/^scene:/, '') as SceneMaterialId]
        return !String(found?.material.texture?.url ?? '').startsWith(`${ARTWORK_URL}${artworkId}/`)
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
