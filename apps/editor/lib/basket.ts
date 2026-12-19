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
  floor?: { finish?: unknown } | null
}

export type ServiceRates = { walls: number; ceiling: number; floor: number }
export type ServiceLine = {
  id: 'walls' | 'ceiling' | 'floor'
  name: string
  area: number
  pence: number
}

export type BasketLine = { id: string; name: string; pence: number | null; includes: string }

/** Every price is supply and fit. A piece with a side this long is "larger": it is fitted, and the old one taken away if needed. */
export const LARGE_ITEM_METRES = 1

export function itemIncludes(dimensions: [number, number, number] | undefined) {
  return Math.max(0, ...(dimensions ?? [])) >= LARGE_ITEM_METRES
    ? 'Supply and fit, old one taken away if needed'
    : 'Supply and delivery'
}

/** Every item in the room, in the order it was added, with its price when it has one. */
export function basketLines(
  nodes: Record<string, BasketNode>,
  priceOf: (assetId: string) => number | null,
): BasketLine[] {
  return Object.values(nodes)
    .filter((node) => node.type === 'item' && node.asset)
    .map((node) => ({
      id: node.id,
      name: node.name?.trim() || node.asset?.name || 'Item',
      pence: priceOf(node.asset!.id),
      includes: itemIncludes(node.asset!.dimensions),
    }))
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
  room: { width: number; length: number; height: number },
  rates: ServiceRates,
): ServiceLine[] {
  const all = Object.values(nodes)
  const floorArea = room.width * room.length
  const wallArea = all
    .filter(
      (node) =>
        node.type === 'wall' &&
        node.start &&
        node.end &&
        (set(node.interiorMaterial) ||
          set(node.interiorMaterialPreset) ||
          set(node.material) ||
          set(node.materialPreset)),
    )
    .reduce(
      (sum, wall) =>
        sum +
        Math.hypot(wall.end![0] - wall.start![0], wall.end![1] - wall.start![1]) *
          (wall.height ?? room.height),
      0,
    )
  const ceilingDone = all.some(
    (node) => node.type === 'ceiling' && (set(node.material) || set(node.materialPreset)),
  )
  const floorDone = all.some(
    (node) =>
      (node.type === 'slab' && (set(node.material) || set(node.materialPreset))) ||
      (node.type === 'zone' && set(node.floor?.finish)),
  )
  const lines: ServiceLine[] = []
  const add = (id: ServiceLine['id'], name: string, area: number) => {
    if (area > 0) lines.push({ id, name, area, pence: Math.round(area * rates[id]) })
  }
  add('walls', 'Supply and fit wall finish', wallArea)
  add('ceiling', 'Supply and fit ceiling finish', ceilingDone ? floorArea : 0)
  add('floor', 'Supply and fit floor finish', floorDone ? floorArea : 0)
  return lines
}

export const formatPence = (pence: number) =>
  new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(pence / 100)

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
