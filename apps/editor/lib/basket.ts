import type { Prices } from './catalogue-prices'
import { featureRefOf } from './feature'
import { faceArea, flatCeilingArea, loftAreas } from './room-loft'
import { BARE_PLASTER, partKeyOf } from './room-parts'
import { STARTER_FLOOR } from './room-reset'
import { faceKeyOf } from './room-resize'
import { roomOutline, type ShapedRoom } from './room-shape'

type BasketNode = {
  id: string
  type: string
  name?: string | null
  parentId?: string | null
  position?: [number, number, number]
  wallT?: number
  asset?: { id: string; name?: string; dimensions?: [number, number, number]; attachTo?: string }
  start?: [number, number]
  end?: [number, number]
  height?: number
  material?: unknown
  materialPreset?: unknown
  interiorMaterial?: unknown
  interiorMaterialPreset?: unknown
  slots?: Record<string, string>
  wallMaterial?: string
  wallOverrides?: { wallId: string; face: string; finish: string }[]
  metadata?: unknown
  floor?: { finish?: unknown } | null
  recipe?: unknown
  parameters?: unknown
}

/** Pence per square metre; null is "Price on request". */
export type ServiceRates = Record<'walls' | 'ceiling' | 'floor', number | null>
export type ServiceLine = {
  id: 'walls' | 'ceiling' | 'floor'
  name: string
  area: number
  pence: number | null
}

export type BasketLine = { id: string; name: string; pence: number | null; includes: string }

/** Every price is supply and fit. A piece with a side this long is "larger": it is fitted, and the old one taken away if needed. */
export const LARGE_ITEM_METRES = 1

export function itemIncludes(dimensions: [number, number, number] | undefined) {
  return Math.max(0, ...(dimensions ?? [])) >= LARGE_ITEM_METRES
    ? 'Supply and fit, old one taken away if needed'
    : 'Supply and delivery'
}

/** Every item and feature in the room, in the order it was added, with its price when it has one. */
export function basketLines(nodes: Record<string, BasketNode>, prices: Prices): BasketLine[] {
  return Object.values(nodes).flatMap((node): BasketLine[] => {
    if (featureRefOf(node)) {
      const { width, height } = (node.parameters ?? {}) as { width?: number; height?: number }
      return [
        {
          id: node.id,
          name: node.name?.trim() || 'Feature',
          pence: prices.feature(node),
          includes: `Made to fit ${[width, height].map((side) => `${Math.round((side ?? 0) * 100)}`).join(' × ')} cm, supply and fit`,
        },
      ]
    }
    if (node.type !== 'item' || !node.asset) return []
    return [
      {
        id: node.id,
        name: node.name?.trim() || node.asset.name || 'Item',
        pence: prices.item(node.asset.id),
        includes: itemIncludes(node.asset.dimensions),
      },
    ]
  })
}

/** The total of the priced lines; items without a price add nothing. */
export const basketTotal = (lines: { pence: number | null }[]) =>
  lines.reduce((sum, line) => sum + (line.pence ?? 0), 0)

const set = (value: unknown) =>
  Array.isArray(value) ? value.length > 0 : value !== undefined && value !== null && value !== ''

/**
 * The supply-and-fit work the room's finishes call for: each of walls, ceiling and floor that carries a
 * paint or finish is charged by its area. Clearing the finish takes the line away.
 */
export function serviceLines(
  nodes: Record<string, BasketNode>,
  room: ShapedRoom & { height: number },
  rates: ServiceRates,
): ServiceLine[] {
  const all = Object.values(nodes)
  const outline = room.shape ? roomOutline(room) : null
  const floorArea = outline?.area ?? room.width * room.length
  const measured = (key: string | null) => {
    const face = outline?.faces.find((one) => one.key === key)
    return face ? faceArea(room, face) : 0
  }
  // Slopes and the ceilings of dormers are charged as ceiling, the sides of a dormer as wall.
  const roof = { walls: 0, ceiling: 0 }
  const sizes = room.shape?.slopes?.length ? loftAreas(room) : null
  for (const node of sizes ? all : []) {
    const key = partKeyOf(node)
    if (!key || node.type !== 'block') continue
    const painted = (slot: string) => set(node.slots?.[slot]) && node.slots?.[slot] !== BARE_PLASTER
    if (painted('body'))
      roof[key.startsWith('dormer') ? 'walls' : 'ceiling'] += sizes?.get(`${key}:body`) ?? 0
    if (painted('ceiling')) roof.ceiling += sizes?.get(`${key}:ceiling`) ?? 0
  }
  const zones = all.filter((node) => node.type === 'zone')
  const everyWall = zones.some((zone) => set(zone.wallMaterial))
  const single = new Set(
    zones.flatMap((zone) => (zone.wallOverrides ?? []).map((override) => override.wallId)),
  )
  const wallArea = all
    .filter(
      (node) =>
        node.type === 'wall' &&
        node.start &&
        node.end &&
        (everyWall ||
          single.has(node.id) ||
          set(node.slots?.a) ||
          set(node.slots?.b) ||
          set(node.interiorMaterial) ||
          set(node.interiorMaterialPreset) ||
          set(node.material) ||
          set(node.materialPreset)),
    )
    .reduce(
      (sum, wall) =>
        sum +
        // A room with corners standing in is measured on the plaster: the lines the walls stand on are
        // longer than some of its faces and shorter than others.
        (outline
          ? measured(faceKeyOf(wall))
          : Math.hypot(wall.end![0] - wall.start![0], wall.end![1] - wall.start![1]) *
            (wall.height ?? room.height)),
      0,
    )
  const ceilingDone = all.some(
    (node) =>
      node.type === 'ceiling' &&
      (set(node.slots?.surface) || set(node.material) || set(node.materialPreset)),
  )
  const floorDone = all.some(
    (node) =>
      (node.type === 'slab' &&
        // The floor every room starts with has not been chosen, so it is not charged.
        ((set(node.slots?.surface) && node.slots?.surface !== STARTER_FLOOR) ||
          set(node.material) ||
          set(node.materialPreset))) ||
      (node.type === 'zone' && set(node.floor?.finish)),
  )
  const lines: ServiceLine[] = []
  const add = (id: ServiceLine['id'], name: string, area: number) => {
    const rate = rates[id]
    if (area > 0)
      lines.push({ id, name, area, pence: rate === null ? null : Math.round(area * rate) })
  }
  add('walls', 'Supply and fit wall finish', wallArea + roof.walls)
  const flat = sizes ? flatCeilingArea(room) : floorArea
  add('ceiling', 'Supply and fit ceiling finish', (ceilingDone ? flat : 0) + roof.ceiling)
  add('floor', 'Supply and fit floor finish', floorDone ? floorArea : 0)
  return lines
}

export const formatPence = (pence: number) =>
  new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(pence / 100)

/** One line's price in words. */
export const priceText = (pence: number | null) =>
  pence === null ? 'Price on request' : formatPence(pence)

/** A total in words. It never passes for the whole price while a line in it has none. */
export function totalText(lines: { pence: number | null }[]) {
  const unpriced = lines.filter((line) => line.pence === null).length
  if (!unpriced) return formatPence(basketTotal(lines))
  if (unpriced === lines.length) return 'Price on request'
  return `${formatPence(basketTotal(lines))} + ${unpriced} on request`
}

/**
 * Where a price label floats in the room, in world metres: just above a floor item, beside a wall
 * item on its wall, and near the top of the room for a ceiling item. Null when it cannot be told.
 */
export function itemLabelPoint(
  nodes: Record<string, BasketNode>,
  item: BasketNode,
  roomHeight: number,
): [number, number, number] | null {
  const at = item.position
  const asset = item.asset
  if (!at || !asset) return null
  const height = asset.dimensions?.[1] ?? 0
  if (asset.attachTo === 'ceiling') return [at[0], Math.max(0.3, roomHeight - 0.3), at[2]]
  if (asset.attachTo) {
    const wall = item.parentId ? nodes[item.parentId] : undefined
    if (!wall?.start || !wall.end) return null
    const length = Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1])
    if (!length) return null
    const along = at[0] / length
    return [
      wall.start[0] + (wall.end[0] - wall.start[0]) * along,
      at[1] + height + 0.1,
      wall.start[1] + (wall.end[1] - wall.start[1]) * along,
    ]
  }
  return [at[0], at[1] + height + 0.1, at[2]]
}
