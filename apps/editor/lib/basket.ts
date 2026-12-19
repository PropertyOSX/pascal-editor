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
}

export type BasketLine = { id: string; name: string; pence: number | null }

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
    }))
}

/** The total of the priced lines; items without a price add nothing. */
export const basketTotal = (lines: BasketLine[]) =>
  lines.reduce((sum, line) => sum + (line.pence ?? 0), 0)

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
