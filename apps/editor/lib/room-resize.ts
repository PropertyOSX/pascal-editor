// Resizing a customer's rectangular room: the node writes that move its four walls, the ceiling
// height and whatever stood in the old footprint. Plain data in, plain writes out; the floor,
// ceiling and room polygon follow from the walls through Pascal's own reconciler.

export type RoomDims = { width: number; length: number; height: number }

export const ROOM_LIMITS = {
  width: { min: 1, max: 50 },
  length: { min: 1, max: 50 },
  height: { min: 2, max: 6 },
} as const

type Node = { id: string; type: string; parentId?: string | null } & Record<string, unknown>
export type NodeWrite = { id: string; data: Record<string, unknown> }

/** A typed dimension in metres, or the message that says what is wrong with it. */
export function parseRoomDims(
  raw: Record<keyof RoomDims, string>,
): { ok: true; dims: RoomDims } | { ok: false; error: string } {
  const names = { width: 'Width', length: 'Length', height: 'Ceiling height' } as const
  const dims = {} as RoomDims
  for (const key of ['width', 'length', 'height'] as const) {
    const text = raw[key].trim().replace(',', '.')
    const value = Number(text)
    const { min, max } = ROOM_LIMITS[key]
    if (text === '' || !Number.isFinite(value))
      return { ok: false, error: `${names[key]} must be a number in metres.` }
    if (value < min || value > max)
      return { ok: false, error: `${names[key]} must be between ${min} and ${max} metres.` }
    dims[key] = Math.round(value * 100) / 100
  }
  return { ok: true, dims }
}

type Point = [number, number]
type Side = 'north' | 'east' | 'south' | 'west'

// The four walls of `blankRoom`, by the side of the room each runs along.
function sideOf(start: [number, number], end: [number, number]): Side | null {
  const [sx, sz] = start
  const [ex, ez] = end
  const level = (a: number, b: number) => Math.abs(a - b) < 1e-6
  if (level(sz, ez)) return sz < 0 ? 'north' : 'south'
  if (level(sx, ex)) return sx < 0 ? 'west' : 'east'
  return null
}

const MARGIN = 0.05
const clamp = (value: number, low: number, high: number) =>
  low > high ? (low + high) / 2 : Math.min(high, Math.max(low, value))

export function planRoomResize({
  nodes,
  siteId,
  levelId,
  current,
  next,
}: {
  nodes: Readonly<Record<string, Node>>
  siteId: string
  levelId: string
  current: RoomDims
  next: RoomDims
}): NodeWrite[] {
  const level = nodes[levelId]
  const site = nodes[siteId]
  if (!level || !site) throw new Error('The room is not loaded.')
  const writes: NodeWrite[] = []

  // The storey plane is the clear height plus the floor build-up the room was made with.
  const plane = (level.height as number) - current.height + next.height
  writes.push({ id: levelId, data: { height: plane } })

  const walls = Object.values(nodes).filter(
    (node) => node.type === 'wall' && node.parentId === levelId,
  )
  const wallLength = new Map<string, number>()
  for (const wall of walls) {
    const start = wall.start as [number, number]
    const end = wall.end as [number, number]
    const side = sideOf(start, end)
    if (!side) throw new Error('This room is not a plain rectangle, so it cannot be resized here.')
    // Wall axes sit half a wall outside the clear dimensions.
    const half = ((wall.thickness as number | undefined) ?? 0.1) / 2
    const x = next.width / 2 + half
    const z = next.length / 2 + half
    const corner: Record<Side, [Point, Point]> = {
      north: [
        [-x, -z],
        [x, -z],
      ],
      east: [
        [x, -z],
        [x, z],
      ],
      south: [
        [x, z],
        [-x, z],
      ],
      west: [
        [-x, z],
        [-x, -z],
      ],
    }
    const [from, to] = corner[side]
    // Keep each wall's own direction, whichever way it was drawn.
    const forward =
      Math.sign(end[0] - start[0]) === Math.sign(to[0] - from[0]) &&
      Math.sign(end[1] - start[1]) === Math.sign(to[1] - from[1])
    const [newStart, newEnd] = forward ? [from, to] : [to, from]
    writes.push({ id: wall.id, data: { start: newStart, end: newEnd, height: plane } })
    wallLength.set(wall.id, side === 'north' || side === 'south' ? next.width : next.length)
  }

  const insideX = next.width / 2 - MARGIN
  const insideZ = next.length / 2 - MARGIN
  for (const node of Object.values(nodes)) {
    // Doors and windows keep their distance from the wall's start, held inside a shorter wall.
    if (node.type === 'door' || node.type === 'window') {
      const wallId = (node.wallId as string | undefined) ?? (node.parentId as string | undefined)
      const length = wallId ? wallLength.get(wallId) : undefined
      const position = node.position as [number, number, number] | undefined
      if (length === undefined || !position) continue
      const half = ((node.width as number | undefined) ?? 0.9) / 2
      const along = clamp(position[0], half + MARGIN, length - half - MARGIN)
      if (along !== position[0])
        writes.push({ id: node.id, data: { position: [along, position[1], position[2]] } })
      continue
    }
    // Furniture on the floor stays where it is unless it would fall outside the new walls.
    if (node.type === 'item' && node.parentId === levelId) {
      const asset = node.asset as { attachTo?: string } | undefined
      const position = node.position as [number, number, number] | undefined
      if (asset?.attachTo || !position) continue
      const x = clamp(position[0], -insideX, insideX)
      const z = clamp(position[2], -insideZ, insideZ)
      if (x !== position[0] || z !== position[2])
        writes.push({ id: node.id, data: { position: [x, position[1], z] } })
    }
  }

  const info = (site.metadata as { propertyRoom?: Record<string, unknown> } | undefined)
    ?.propertyRoom
  writes.push({
    id: siteId,
    data: {
      metadata: { ...(site.metadata as object), propertyRoom: { ...info, ...next } },
    },
  })
  return writes
}
