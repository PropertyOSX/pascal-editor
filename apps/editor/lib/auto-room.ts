import {
  type AnyNode,
  type AssetInput,
  ItemNode,
  type MaterialCatalogItem,
  toLibraryMaterialRef,
  type WallNode,
} from '@pascal-app/core'
import {
  aabbsOverlap,
  collectDoorKeepouts,
  itemPlanAabb,
  type PlanAabb,
} from '@pascal-app/core/agent-operations'
import type { ProceduralItemNode } from '@pascal-app/core/procedural-items'
import { type RoomWall, roomWalls } from './artwork-on-wall'
import type { FittedFeature, StudioStyle, StyleRequirement } from './feature'
import { featureRefOf } from './feature'
import { beforeWall, fitFeature, planBoxOf } from './feature-fit'
import { assetOn, type Place, placesOf } from './places'
import { roomLevelId } from './room-level'
import { headroomOver } from './room-loft'
import { nearestFit, roomOutline, type ShapedRoom } from './room-shape'

// Filling a room from our own catalogue: what the room needs, which products suit it, and where each one goes.
// It is a set of rules, not a guess: a product is used only when Cocoon says a person has approved what it is
// and where it stands, and whatever cannot be done is said, with the reason.

type Nodes = Readonly<Record<string, AnyNode | undefined>>
type Room = ShapedRoom & { height: number }
type Point = { x: number; z: number }

/** What Cocoon says about a product once a person has approved it. */
export type RoomFacts = {
  productType: string | null
  roomTypes: string[]
  styles: string[]
  collection: string | null
  colours: string[]
  materials: string[]
  placement: string | null
  clearanceMm: Record<'front' | 'back' | 'left' | 'right', number | null>
  fixingHeightMm: number | null
  pairsWith: string[]
  readiness: { fillable?: boolean }
}
type Known<T> = T & { roomFacts: RoomFacts }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The products and finishes that may be chosen without a person choosing them. */
export function fillable<T extends object>(list: readonly T[]): Known<T>[] {
  return list.filter((one): one is Known<T> => {
    const roomFacts = (one as { roomFacts?: unknown }).roomFacts
    return (
      isRecord(roomFacts) &&
      typeof roomFacts.productType === 'string' &&
      isRecord(roomFacts.readiness) &&
      roomFacts.readiness.fillable === true &&
      isRecord(roomFacts.clearanceMm) &&
      [roomFacts.roomTypes, roomFacts.styles, roomFacts.materials, roomFacts.pairsWith].every(
        Array.isArray,
      )
    )
  })
}

const object = (productType: string, min: number, max = min): StyleRequirement => ({
  productType,
  surface: 'object',
  min,
  max,
})

/** What each room needs when no style is chosen; a style from Cocoon brings its own list. */
const BASICS: Record<string, StyleRequirement[]> = {
  living_room: [
    object('sofa', 1),
    object('coffee_table', 1),
    object('tv_unit', 0, 1),
    object('armchair', 0, 1),
    object('rug', 0, 1),
  ],
  bedroom: [object('bed', 1), object('bedside_table', 1, 2), object('wardrobe', 0, 1)],
  dining_room: [object('dining_table', 1), object('dining_chair', 2, 6)],
  office: [object('desk', 1), object('dining_chair', 1)],
  hallway: [object('console_table', 0, 1), object('mirror', 0, 1)],
}
export const ROOM_TYPES: { id: string; name: string }[] = [
  { id: 'living_room', name: 'Living room' },
  { id: 'bedroom', name: 'Bedroom' },
  { id: 'dining_room', name: 'Dining room' },
  { id: 'kitchen', name: 'Kitchen' },
  { id: 'open_plan', name: 'Open plan kitchen and living' },
  { id: 'bathroom', name: 'Bathroom' },
  { id: 'office', name: 'Office' },
  { id: 'hallway', name: 'Hallway' },
  { id: 'utility', name: 'Utility' },
]

/** Bigger and more important first, so what a piece goes with is there before it. */
const ORDER = [
  'kitchen_run',
  'kitchen_tall',
  'kitchen_island',
  'bar_stool',
  'bed',
  'sofa',
  'dining_table',
  'desk',
  'wc',
  'basin',
  'tv_unit',
  'coffee_table',
  'bedside_table',
  'wardrobe',
  'armchair',
  'dining_chair',
  'console_table',
  'cabinet',
  'side_table',
  'floor_lamp',
  'mirror',
  'rug',
  'table_lamp',
  'ornament',
]
const rank = (type: string) => (ORDER.includes(type) ? ORDER.indexOf(type) : ORDER.length)
const plain = (type: string) => type.replaceAll('_', ' ').replace(/\btv\b/, 'TV')

/** Clear floor kept in front of a piece when the supplier gives none. */
const FRONT: Record<string, number> = {
  sofa: 0.4,
  bed: 0.6,
  wardrobe: 0.7,
  desk: 0.7,
  tv_unit: 0.4,
  cabinet: 0.6,
  wc: 0.6,
  basin: 0.6,
}
const GAP = 0.03
const WALK = 0.75
const STEP = 0.1

/** Small finishing touches, used where the catalogue has one and the room has somewhere to stand it. */
const TOUCHES: Record<string, StyleRequirement[]> = {
  living_room: [object('table_lamp', 0, 1), object('ornament', 0, 1)],
  bedroom: [object('table_lamp', 0, 2)],
  dining_room: [object('ornament', 0, 1)],
  office: [object('table_lamp', 0, 1)],
  hallway: [object('table_lamp', 0, 1)],
}
/** What small things stand on, the likeliest first. The top of these is their full height unless Cocoon says. */
const TOPS = ['bedside_table', 'side_table', 'console_table', 'coffee_table', 'dining_table']
const NEEDS_TOP_HEIGHT = ['desk', 'tv_unit', 'cabinet']
const NO_TOP = 'no table for it to stand on'

/** Where to try a product: where Cocoon says it usually goes, then anywhere else it may. */
function placesFor({ roomFacts, attachTo, ...asset }: Known<AssetInput>): Place[] {
  const usual: Place =
    roomFacts.placement === 'on_furniture'
      ? 'table'
      : roomFacts.placement === 'wall_hung'
        ? 'wall'
        : roomFacts.placement === 'ceiling'
          ? 'ceiling'
          : 'floor'
  const places = placesOf(asset)
  if (places) return [...places].sort((a, b) => Number(b === usual) - Number(a === usual))
  if (attachTo) return [attachTo === 'ceiling' ? 'ceiling' : 'wall']
  return usual === 'floor' || usual === 'table' ? [usual] : []
}

type Put = { id: string; asset: Known<AssetInput>; type: string; box: PlanAabb; at: Point; spin: number }
type Spot = { at: Point; spin: number }

const turned = (spin: number, x: number, z: number): Point => ({
  // An item's front is its +Z.
  x: x * Math.cos(spin) + z * Math.sin(spin),
  z: -x * Math.sin(spin) + z * Math.cos(spin),
})
const from = (one: { at: Point; spin: number }, x: number, z: number): Point => {
  const move = turned(one.spin, x, z)
  return { x: one.at.x + move.x, z: one.at.z + move.z }
}

/** The floor in front of a piece that has to stay clear for it to be used. */
function frontOf(asset: Known<AssetInput>, type: string, { at, spin }: Spot): PlanAabb | null {
  const given = asset.roomFacts.clearanceMm.front
  const need = given === null ? (FRONT[type] ?? 0) : given / 1000
  if (!need) return null
  const [wide = 1, , deep = 1] = asset.dimensions ?? []
  const middle = from({ at, spin }, 0, deep / 2 + need / 2)
  return itemPlanAabb([middle.x, 0, middle.z], [wide, 0, need], spin)
}

/** Along a wall from its middle outwards, or from a place on it that is wanted. */
function* along(width: number, size: number, wanted = width / 2) {
  const [low, high] = [size / 2 + GAP, width - size / 2 - GAP]
  if (low > high) return
  const start = Math.min(high, Math.max(low, wanted))
  yield start
  for (let off = STEP; off < width; off += STEP) {
    if (start + off <= high) yield start + off
    if (start - off >= low) yield start - off
  }
}

export type PlannedItem = { node: ItemNode; type: string; name: string; pence: number | null }
export type PlannedFinish = {
  surface: 'wall' | 'floor' | 'ceiling'
  material: MaterialCatalogItem
  pence: number | null
}
export type PlannedFeature = {
  node: ProceduralItemNode
  feature: FittedFeature
  wall: string
  pence: number | null
}
export type RoomDesign = {
  /** The fitted piece the room is arranged around, when one suits it. */
  feature: PlannedFeature | null
  items: PlannedItem[]
  finishes: PlannedFinish[]
  skipped: { what: string; reason: string }[]
  pence: number
  /** What went in of the furniture the room cannot do without. */
  essentials: string[]
  /** Pieces in it that are "Price on request", so the total is not the whole of it. */
  unpriced: number
}

type Plan = {
  room: Room
  nodes: Nodes
  assets: readonly AssetInput[]
  /** Left out, the walls, floor and ceiling stay as they are. */
  materials?: readonly MaterialCatalogItem[] | null
  /** Left out, no fitted piece is added. */
  features?: readonly FittedFeature[] | null
  roomType: string
  style?: StudioStyle | null
  budgetPence?: number | null
  /** 0 is the best match; each next one starts from another choice of products. */
  variant?: number
  priceOf: (assetId: string) => number | null
  /** What a feature costs as it is fitted here. */
  featurePence?: (node: ProceduralItemNode) => number | null
  /** What having a finish fitted costs in this room. */
  finishPence?: (surface: PlannedFinish['surface']) => number | null
}

/** The piece of furniture a kind of feature does the job of, so the room is not given both. */
const INSTEAD_OF: Record<string, string> = { tv_wall: 'tv_unit', wardrobe: 'wardrobe' }
/** The kinds that suit a room most, first. Kitchens and partitions are planned with a person. */
const KINDS: Record<string, string[]> = {
  living_room: ['tv_wall', 'feature_wall', 'wall_panelling'],
  bedroom: ['wardrobe', 'feature_wall', 'wall_panelling'],
}
const OTHER_KINDS = ['feature_wall', 'wall_panelling']
/** Clear floor in front of a feature: to open its doors, or to stand back from it. */
const FEATURE_FRONT: Record<string, number> = { wardrobe: 0.7, tv_wall: 0.5 }
/** Each try plans the whole room again, so only the likeliest places are tried. */
const MOST_TRIES = 8

/**
 * A whole room: the best fitted feature for its style with the furniture arranged round it. A feature is kept
 * only where everything the room cannot do without still goes in, and within the same budget.
 */
export function designRoom(plan: Plan): RoomDesign {
  const bare = furnish(plan, null)
  const { features, style, room, nodes, roomType, budgetPence = null, variant = 0 } = plan
  if (!style || !features?.length) return bare
  // One fitted feature makes a room; a customer who wants a second adds it from the catalogue.
  if (Object.values(nodes).some((node) => node && featureRefOf(node))) return bare

  const kinds = KINDS[roomType] ?? OTHER_KINDS
  // Nor is a fitted wardrobe offered to a room that has a wardrobe.
  const types = new Map(
    plan.assets.map((one) => [one.id, (one as Partial<Known<AssetInput>>).roomFacts?.productType]),
  )
  const have = Object.values(nodes).map((node) => node?.type === 'item' && types.get(node.asset.id))
  const suited = features
    .filter(
      (one) =>
        !have.includes(INSTEAD_OF[one.category] ?? '') &&
        kinds.includes(one.category) &&
        one.styles.includes(style.code) &&
        one.roomTypes.includes(roomType),
    )
    .map((feature) => ({ feature, ...bestFinish(feature, style, plan.materials ?? []) }))
    .sort(
      (a, b) =>
        kinds.indexOf(a.feature.category) - kinds.indexOf(b.feature.category) ||
        b.suits - a.suits ||
        a.feature.id.localeCompare(b.feature.id),
    )
  const left = (reason: string): RoomDesign => ({
    ...bare,
    skipped: [...bare.skipped, { what: 'fitted feature', reason }],
  })
  if (!suited.length) return left(`nothing approved in ${style.name} yet`)

  const turn = variant % suited.length
  const pence = plan.featurePence ?? (() => null)
  const walls = roomWalls(nodes, room)
  let reason = 'no clear wall for it'
  let tries = 0
  let second: RoomDesign | null = null
  for (const { feature, slots } of [...suited.slice(turn), ...suited.slice(0, turn)]) {
    const fits = walls
      .flatMap((wall) => {
        const fit = fitFeature({ feature, wall, room, nodes, slots })
        if (!fit.ok) return []
        // A finish that would leave it without a price is not worth losing the price for.
        const cost = pence(fit.node)
        const plainer = cost === null ? { ...fit.node, slots: {} } : fit.node
        const node = cost === null && pence(plainer) !== null ? plainer : fit.node
        return [{ wall, node, width: fit.width, pence: pence(node) }]
      })
      .sort((a, b) => b.width - a.width)
    for (const { wall, node, pence: cost } of fits) {
      if (budgetPence !== null && cost === null) {
        reason = 'it has no price yet'
        continue
      }
      if (budgetPence !== null && cost! > budgetPence) {
        reason = 'over the budget'
        continue
      }
      if (tries++ >= MOST_TRIES) return second ?? left(reason)
      const made = furnish(plan, { node, feature, wall: wall.name, pence: cost })
      const count = (one: string[], type: string) => one.filter((other) => other === type).length
      const covered = INSTEAD_OF[feature.category]
      const lost = bare.essentials.some(
        (type) => type !== covered && count(made.essentials, type) < count(bare.essentials, type),
      )
      if (lost) {
        const short = made.skipped.some((one) => one.reason === 'over the budget')
        reason = short ? 'over the budget' : 'it would leave no room for the furniture'
        continue
      }
      // A TV wall is for watching, so a place the sofa can face comes before one it cannot.
      if (feature.category !== 'tv_wall' || faces(made, wall)) return made
      second ??= made
    }
  }
  return second ?? left(reason)
}

/** Whether the sofa, if there is one, looks at this wall. */
function faces(made: RoomDesign, wall: RoomWall) {
  const sofa = made.items.find((one) => one.type === 'sofa')?.node
  if (!sofa) return true
  const ahead = turned(sofa.rotation[1], 0, 1)
  return ahead.x * wall.normal.x + ahead.z * wall.normal.z < -0.99
}

/** The finish of each part that is made of what the style prefers; the rest stay as they come. */
function bestFinish(
  feature: FittedFeature,
  style: StudioStyle,
  materials: readonly MaterialCatalogItem[],
) {
  const liked = new Map(
    fillable(materials).map((one) => [
      one.id,
      one.roomFacts.materials.filter((name) => style.preferredMaterials.includes(name)).length,
    ]),
  )
  const slots: Record<string, string> = {}
  let suits = 0
  for (const slotId of new Set(feature.allowedFinishes.map((one) => one.slotId))) {
    const best = feature.allowedFinishes
      .filter((one) => one.slotId === slotId)
      .flatMap((one) => one.finishAssetIds)
      .sort((a, b) => (liked.get(b) ?? 0) - (liked.get(a) ?? 0))[0]
    if (!best || !liked.get(best)) continue
    slots[slotId] = toLibraryMaterialRef(best)
    suits += liked.get(best)!
  }
  return { slots, suits }
}

/** The furniture and finishes of a room, round the feature it is given if there is one. */
function furnish(
  {
    room,
    nodes: before,
    assets,
    materials = null,
    roomType,
    style = null,
    budgetPence = null,
    variant = 0,
    priceOf,
    finishPence = () => 0,
  }: Plan,
  feature: PlannedFeature | null,
): RoomDesign {
  const nodes: Nodes = feature ? { ...before, [feature.node.id]: feature.node as AnyNode } : before
  const levelId = roomLevelId(nodes as never)
  const outline = roomOutline(room)
  const walls = roomWalls(nodes, room)
  const all = Object.values(nodes).filter((node): node is AnyNode => !!node)
  const doors = collectDoorKeepouts(all).map((door) => door.aabb)
  const known = new Map(
    assets.map((asset) => [asset.id, (asset as { roomFacts?: unknown }).roomFacts]),
  )

  const placed: Put[] = []
  /** What was there before, which nothing is put on top of. */
  const standing: PlanAabb[] = []
  const have = new Map<string, number>()
  for (const node of all) {
    if (node.type === 'procedural-item') {
      const box = planBoxOf(node, nodes)
      if (box) standing.push(box)
    }
    if (node.type !== 'item') continue
    const facts = known.get(node.asset.id)
    const type = isRecord(facts) && typeof facts.productType === 'string' ? facts.productType : null
    if (type) have.set(type, (have.get(type) ?? 0) + 1)
    if (node.asset.attachTo || node.parentId !== levelId) continue
    const spin = node.rotation[1]
    const box = itemPlanAabb(node.position, node.asset.dimensions, spin)
    if (type) {
      const asset = { ...node.asset, roomFacts: facts as RoomFacts } as Known<AssetInput>
      placed.push({ id: node.id, asset, type, box, at: { x: node.position[0], z: node.position[2] }, spin })
    }
    if ((node.asset.dimensions?.[1] ?? 1) >= 0.05) standing.push(box)
  }
  const kept: PlanAabb[] = placed.flatMap((one) => frontOf(one.asset, one.type, one) ?? [])
  const featureWall = feature && walls.find((wall) => wall.id === feature.node.wallId)
  const featureBox = feature && planBoxOf(feature.node as AnyNode, nodes)
  if (feature && featureWall && featureBox) {
    const { normal } = featureWall
    const out = FEATURE_FRONT[feature.feature.category] ?? 0
    kept.push({
      minX: Math.min(featureBox.minX, featureBox.minX + normal.x * out),
      maxX: Math.max(featureBox.maxX, featureBox.maxX + normal.x * out),
      minZ: Math.min(featureBox.minZ, featureBox.minZ + normal.z * out),
      maxZ: Math.max(featureBox.maxZ, featureBox.maxZ + normal.z * out),
    })
  }
  const the = (...types: string[]) => placed.find((one) => types.includes(one.type))

  const inside = (box: PlanAabb, tall: number) => {
    const half = { x: (box.maxX - box.minX) / 2, z: (box.maxZ - box.minZ) / 2 }
    const at = { x: (box.minX + box.maxX) / 2, z: (box.minZ + box.maxZ) / 2 }
    const near = nearestFit(room, half, at, tall)
    return !!near && Math.abs(near.x - at.x) < 1e-6 && Math.abs(near.z - at.z) < 1e-6
  }
  /** Whether a piece can stand here: in the room, off the doors, off everything else, with room to use it. */
  function stands(asset: Known<AssetInput>, type: string, spot: Spot, goesWith?: Put) {
    const tall = asset.dimensions?.[1] ?? 1
    const box = itemPlanAabb([spot.at.x, 0, spot.at.z], asset.dimensions, spot.spin)
    if (!inside(box, tall)) return null
    if (type === 'rug') return box
    if (doors.some((door) => aabbsOverlap(box, door))) return null
    if (standing.some((other) => aabbsOverlap(box, other))) return null
    // A coffee table belongs in the space in front of its sofa; anything else would be in the way there.
    const own = goesWith && frontOf(goesWith.asset, goesWith.type, goesWith)
    const clear = kept.filter((zone) => !own || JSON.stringify(zone) !== JSON.stringify(own))
    if (clear.some((zone) => aabbsOverlap(box, zone))) return null
    const front = frontOf(asset, type, spot)
    if (front && (!inside(front, 0) || standing.some((other) => aabbsOverlap(front, other))))
      return null
    return box
  }

  /** Against one wall, facing the room, never across a door and never standing up in front of a window. */
  function againstWall(asset: Known<AssetInput>, type: string, wall: RoomWall, wanted?: number) {
    const [wide = 1, tall = 1, deep = 1] = asset.dimensions ?? []
    const back = (asset.roomFacts.clearanceMm.back ?? 0) / 1000
    const spin = Math.atan2(wall.normal.x, wall.normal.z)
    for (const middle of along(wall.width, wide, wanted)) {
      if (
        wall.holes.some(
          (hole) =>
            hole.x < middle + wide / 2 && hole.x + hole.w > middle - wide / 2 && hole.y < tall,
        )
      )
        continue
      const out = deep / 2 + GAP + back
      const at = {
        x: wall.corner.x + wall.right.x * middle + wall.normal.x * out,
        z: wall.corner.z + wall.right.z * middle + wall.normal.z * out,
      }
      if (stands(asset, type, { at, spin })) return { at, spin }
    }
    return null
  }
  /** Longest clear wall first; the wall a piece should face comes before them. */
  const clearest = [...walls].sort((a, b) => {
    const free = (wall: RoomWall) => wall.width - wall.holes.reduce((sum, hole) => sum + hole.w, 0)
    return free(b) - free(a)
  })
  const onWalls = (
    asset: Known<AssetInput>,
    type: string,
    first: { wall: RoomWall; wanted: number }[] = [],
    others = true,
  ) => {
    for (const { wall, wanted } of first) {
      const spot = againstWall(asset, type, wall, wanted)
      if (spot) return spot
    }
    if (others)
      for (const wall of clearest) {
        const spot = againstWall(asset, type, wall)
        if (spot) return spot
      }
    return null
  }
  /** The wall a piece looks at, and the place on it straight ahead. */
  const facing = (one: Put) =>
    walls
      .filter((wall) => {
        const ahead = turned(one.spin, 0, 1)
        return ahead.x * wall.normal.x + ahead.z * wall.normal.z < -0.99
      })
      .map((wall) => {
        const seen = beforeWall(wall, one.box)
        return { wall, wanted: (seen.x.from + seen.x.to) / 2, far: seen.out.from }
      })
      .filter((one) => one.wanted > 0 && one.wanted < one.wall.width && one.far > 0)
      .sort((a, b) => a.far - b.far)

  /** Seats go under what they belong to, so that does not count as in the way. */
  function besides(one: Put, find: () => Spot | null) {
    const own = standing.indexOf(one.box)
    if (own >= 0) standing.splice(own, 1)
    const spot = find()
    if (own >= 0) standing.splice(own, 0, one.box)
    return spot
  }

  function spotFor(asset: Known<AssetInput>, type: string): Spot | null {
    const [wide = 1, , deep = 1] = asset.dimensions ?? []
    const first = (spots: (Spot | null)[], goesWith?: Put) =>
      spots.find((spot) => spot && stands(asset, type, spot, goesWith)) ?? null
    const seat = the('sofa', 'armchair')
    if (type === 'coffee_table' && seat) {
      const sofaDeep = seat.asset.dimensions?.[2] ?? 1
      return first(
        [0.4, 0.35, 0.5].map((gap) => ({
          at: from(seat, 0, sofaDeep / 2 + gap + deep / 2),
          spin: seat.spin,
        })),
        seat,
      )
    }
    if (type === 'bedside_table') {
      const bed = the('bed')
      if (!bed) return null
      const [bedWide = 1, , bedDeep = 1] = bed.asset.dimensions ?? []
      return first(
        [-1, 1].map((side) => ({
          at: from(bed, side * (bedWide / 2 + 0.05 + wide / 2), (deep - bedDeep) / 2),
          spin: bed.spin,
        })),
      )
    }
    if (roomType === 'open_plan' && type === 'kitchen_run') {
      // At one end, which leaves the length of the room to live in.
      for (const wall of [...walls].sort((a, b) => a.width - b.width)) {
        const spot = againstWall(asset, type, wall)
        if (spot) return spot
      }
      return null
    }
    if (roomType === 'open_plan' && type === 'sofa' && the('kitchen_run')) {
      // Along a side wall at the far end, so the TV can face it and the kitchen is behind.
      const run = the('kitchen_run')!
      const ahead = turned(run.spin, 0, 1)
      const sides = walls
        .filter((wall) => Math.abs(ahead.x * wall.normal.x + ahead.z * wall.normal.z) < 0.01)
        .map((wall) => {
          const away = (at: number) =>
            Math.hypot(
              wall.corner.x + wall.right.x * at - run.at.x,
              wall.corner.z + wall.right.z * at - run.at.z,
            )
          const room = Math.min(wall.width / 2, wide / 2 + 0.8)
          return { wall, wanted: away(0) > away(wall.width) ? room : wall.width - room }
        })
      return onWalls(asset, type, sides)
    }
    if (type === 'kitchen_island') {
      const run = the('kitchen_run')
      if (!run) return null
      const out = (run.asset.dimensions?.[2] ?? 0.6) / 2 + deep / 2
      // A metre to walk and open a dishwasher, and never under 900 mm.
      return first(
        [1, 1.1, 0.9].flatMap((gap) =>
          [0, 0.3, -0.3, 0.6, -0.6].map((x) => ({
            at: from(run, x, out + gap),
            spin: run.spin,
          })),
        ),
      )
    }
    if (type === 'kitchen_tall' && the('kitchen_run')) {
      const run = the('kitchen_run')!
      const beside = ((run.asset.dimensions?.[0] ?? 0) + wide) / 2 + 0.01
      const wall = walls.find((one) => backs(run, one))
      const spot =
        wall &&
        onWalls(
          asset,
          type,
          [-1, 1].map((end) => ({ wall, wanted: middleOn(wall, run.box) + end * beside })),
          false,
        )
      return spot || onWalls(asset, type)
    }
    if (type === 'bar_stool') {
      const island = the('kitchen_island')
      if (!island) return null
      const [islandWide = 1, , islandDeep = 1] = island.asset.dimensions ?? []
      const seats = Math.max(1, Math.floor(islandWide / 0.65))
      // The top overhangs on the side away from the kitchen, and a stool tucks in under it.
      return besides(island, () =>
        first(
          Array.from({ length: seats }, (_, i) => ({
            at: from(
              island,
              ((i + 0.5) / seats - 0.5) * islandWide,
              islandDeep / 2 + deep / 2 - 0.15,
            ),
            spin: island.spin + Math.PI,
          })),
          island,
        ),
      )
    }
    if (type === 'dining_chair') {
      const table = the('dining_table', 'desk')
      if (!table) return null
      const [tableWide = 1, , tableDeep = 1] = table.asset.dimensions ?? []
      // A little under the top, as a chair is pushed in.
      const out = tableDeep / 2 + deep / 2 - 0.1
      const end = tableWide / 2 + deep / 2 - 0.1
      const perSide = table.type === 'desk' ? 1 : Math.max(1, Math.floor(tableWide / (wide + 0.15)))
      const places = Array.from({ length: perSide }, (_, i) => {
        const x = ((i + 0.5) / perSide - 0.5) * tableWide
        const near = { at: from(table, x, out), spin: table.spin + Math.PI }
        return table.type === 'desk'
          ? [near]
          : [near, { at: from(table, x, -out), spin: table.spin }]
      }).flat()
      if (table.type !== 'desk')
        places.push(
          { at: from(table, end, 0), spin: table.spin - Math.PI / 2 },
          { at: from(table, -end, 0), spin: table.spin + Math.PI / 2 },
        )
      return besides(table, () => first(places, table))
    }
    if (type === 'rug') {
      const under = the('coffee_table') ?? the('bed', 'dining_table')
      return first([{ at: under?.at ?? { x: 0, z: 0 }, spin: under?.spin ?? 0 }])
    }
    if (type === 'sofa' && feature?.feature.category === 'tv_wall' && featureWall && featureBox) {
      // Looking at the TV: on the wall across from it, as near as can be to straight ahead.
      const across = walls
        .filter((wall) => {
          const { x, z } = wall.normal
          return x * featureWall.normal.x + z * featureWall.normal.z < -0.99
        })
        .map((wall) => ({ wall, wanted: middleOn(wall, featureBox) }))
      return onWalls(asset, type, across)
    }
    if (type === 'tv_unit' && the('sofa')) {
      // It has to be seen from the sofa, so it goes nowhere else.
      return onWalls(asset, type, facing(the('sofa')!), false)
    }
    if (type === 'armchair' && the('coffee_table')) {
      const table = the('coffee_table')!
      const reach = (table.asset.dimensions?.[0] ?? 1) / 2 + 0.45 + deep / 2
      const spot = first([
        { at: from(table, reach, 0), spin: table.spin - Math.PI / 2 },
        { at: from(table, -reach, 0), spin: table.spin + Math.PI / 2 },
      ])
      if (spot) return spot
    }
    if ((type === 'side_table' || type === 'floor_lamp') && the('sofa', 'armchair', 'bed')) {
      const by = the('sofa', 'armchair', 'bed')!
      const [byWide = 1, , byDeep = 1] = by.asset.dimensions ?? []
      const spot = first(
        [1, -1].map((side) => ({
          at: from(by, side * (byWide / 2 + 0.05 + wide / 2), (deep - byDeep) / 2),
          spin: by.spin,
        })),
      )
      if (spot) return spot
    }
    if (asset.roomFacts.placement === 'free_standing') {
      // In the middle with room to walk round, then as near to it as there is.
      const around = (spot: Spot) => {
        const box = itemPlanAabb(
          [spot.at.x, 0, spot.at.z],
          [wide + 2 * WALK, 0, deep + 2 * WALK],
          spot.spin,
        )
        return inside(box, 0) && !standing.some((other) => aabbsOverlap(box, other))
      }
      const long = room.width > room.length ? 0 : Math.PI / 2
      const spots: Spot[] = []
      for (let x = -room.width / 2; x <= room.width / 2; x += 0.25)
        for (let z = -room.length / 2; z <= room.length / 2; z += 0.25)
          for (const spin of [long, Math.PI / 2 - long]) spots.push({ at: { x, z }, spin })
      const off = ({ at, spin }: Spot) => Math.hypot(at.x, at.z) + (spin === long ? 0 : 0.5)
      spots.push({ at: { x: 0, z: 0 }, spin: long })
      return first(spots.sort((a, b) => off(a) - off(b)).filter(around))
    }
    return onWalls(asset, type)
  }

  /** On top of the likeliest table with nothing on it yet that is big enough. */
  function onTable(asset: Known<AssetInput>): ItemNode | null {
    const [wide = 1, , deep = 1] = asset.dimensions ?? []
    const order = (one: Put) => [...TOPS, ...NEEDS_TOP_HEIGHT].indexOf(one.type)
    for (const table of placed.filter((one) => order(one) >= 0).sort((a, b) => order(a) - order(b))) {
      const [topWide = 0, tall = 0, topDeep = 0] = table.asset.dimensions ?? []
      const height = table.asset.surface?.height ?? (TOPS.includes(table.type) ? tall : null)
      if (height === null || topped.has(table.id) || wide > topWide || deep > topDeep) continue
      topped.add(table.id)
      return item(asset, table.id, [0, height, 0], 0)
    }
    return null
  }
  const topped = new Set(
    all.flatMap((node) => (node.type === 'item' && node.parentId ? [node.parentId] : [])),
  )

  /** A piece that hangs: on a wall at its fixing height, or from the middle of a flat ceiling. */
  function hang(asset: Known<AssetInput>, type: string): ItemNode | string {
    const [wide = 1, tall = 1] = asset.dimensions ?? []
    if (asset.attachTo === 'ceiling') {
      const ceiling = all.find((node) => node.type === 'ceiling')
      if (!ceiling || room.shape?.slopes?.length) return 'the ceiling is not flat'
      const over = the('kitchen_island', 'dining_table')?.at ?? { x: 0, z: 0 }
      if (hung.ceiling) return 'there is one there already'
      hung.ceiling = true
      return item(asset, ceiling.id, [over.x, -tall, over.z], 0)
    }
    const fixing = asset.roomFacts.fixingHeightMm
    const foot = fixing === null ? 1.5 - tall / 2 : fixing / 1000
    const above = the(type === 'mirror' ? 'console_table' : 'sofa', 'bed')
    const order = above ? [...walls].sort((a, b) => backs(above, b) - backs(above, a)) : clearest
    for (const wall of order) {
      let wanted = above && backs(above, wall) ? middleOn(wall, above.box) : undefined
      // Wall lights go one to each side of what is under them, or of the middle of the wall.
      if (type === 'wall_light') {
        const up = result.items.filter((one) => one.type === type).length
        wanted = (wanted ?? wall.width / 2) + (up % 2 ? 1 : -1) * 0.85
      }
      const face = outline.faces[wall.index]!
      for (const middle of along(wall.width, wide, wanted)) {
        const [u0, u1] = [middle - wide / 2, middle + wide / 2]
        if (foot + tall > headroomOver(room, face.from, face.to, u0, u1)) continue
        const busy = [
          ...wall.holes.map((hole) => ({ ...hole, x: hole.x - 0.05, w: hole.w + 0.1 })),
          ...onWall(wall),
        ]
        if (busy.some((b) => b.x < u1 && b.x + b.w > u0 && b.y < foot + tall && b.y + b.h > foot))
          continue
        const node = nodes[wall.id] as WallNode
        const length = Math.hypot(node.end[0] - node.start[0], node.end[1] - node.start[1])
        const u = wall.start + wall.along * middle
        const front = wall.face === 'a'
        const z =
          asset.attachTo === 'wall-side' ? ((front ? 1 : -1) * (node.thickness ?? 0.1)) / 2 : 0
        hung.walls.push({ wall: wall.id, x: u0, w: wide, y: foot, h: tall })
        return item(asset, wall.id, [u, foot + wall.floor, z], front ? 0 : Math.PI, {
          wallId: wall.id,
          wallT: u / length,
          side: front ? 'front' : 'back',
        })
      }
    }
    return 'no clear wall for it'
  }
  const hung: {
    ceiling: boolean
    walls: { wall: string; x: number; w: number; y: number; h: number }[]
  } = {
    ceiling: all.some((node) => node.type === 'item' && node.asset.attachTo === 'ceiling'),
    walls: [],
  }
  /** What already takes up part of a wall: pictures, features, and tall furniture in front of it. */
  const onWall = (wall: RoomWall) => [
    ...hung.walls.filter((one) => one.wall === wall.id),
    ...all.flatMap((node) => {
      if (node.type !== 'item' || node.parentId !== wall.id) return []
      const [w = 0, h = 0] = node.asset.dimensions ?? []
      const middle = (node.position[0] - wall.start) * wall.along
      return [{ x: middle - w / 2, w, y: node.position[1] - wall.floor, h }]
    }),
    ...[
      ...all.flatMap((node) => {
        const box = node.type === 'procedural-item' ? planBoxOf(node, nodes) : null
        return box ? [{ box, tall: room.height }] : []
      }),
      ...placed.map((one) => ({ box: one.box, tall: one.asset.dimensions?.[1] ?? 1 })),
    ].flatMap(({ box, tall }) => {
      const seen = beforeWall(wall, box)
      return seen.out.from < 0.3 && seen.out.to > 0
        ? [{ x: seen.x.from, w: seen.x.to - seen.x.from, y: 0, h: tall }]
        : []
    }),
  ]
  const middleOn = (wall: RoomWall, box: PlanAabb) => {
    const { x } = beforeWall(wall, box)
    return (x.from + x.to) / 2
  }
  const backs = (one: Put, wall: RoomWall) => {
    const ahead = turned(one.spin, 0, 1)
    return ahead.x * wall.normal.x + ahead.z * wall.normal.z > 0.99 &&
      beforeWall(wall, one.box).out.from < 0.4
      ? 1
      : 0
  }

  function item(
    { roomFacts: _facts, ...asset }: Known<AssetInput>,
    parentId: string,
    position: [number, number, number],
    spin: number,
    extra: object = {},
  ) {
    // So that a small thing can be moved about on it by hand too.
    const top = TOPS.includes(_facts.productType ?? '') && !asset.attachTo && !asset.surface
    return ItemNode.parse({
      name: asset.name,
      parentId,
      position,
      rotation: [0, spin, 0],
      asset: top ? { ...asset, surface: { height: asset.dimensions?.[1] ?? 1 } } : asset,
      ...extra,
    })
  }

  const result: RoomDesign = {
    feature,
    items: [],
    finishes: [],
    skipped: [],
    essentials: [],
    pence: feature?.pence ?? 0,
    unpriced: feature && feature.pence === null ? 1 : 0,
  }
  const covered = feature && INSTEAD_OF[feature.feature.category]
  const asked = (style?.rooms.find((one) => one.roomType === roomType)?.requirements ??
    (style ? [] : BASICS[roomType]) ??
    []) as StyleRequirement[]
  const suits = (facts: RoomFacts) =>
    (!facts.roomTypes.length || facts.roomTypes.includes(roomType)) &&
    (!style || facts.styles.includes(style.code))
  const products = fillable(assets).filter((asset) => suits(asset.roomFacts))
  const touches = (TOUCHES[roomType] ?? []).filter(
    (one) =>
      !asked.some((other) => other.productType === one.productType) &&
      products.some((asset) => asset.roomFacts.productType === one.productType),
  )
  const needs = [...asked, ...touches]

  const chosen: Known<AssetInput>[] = placed.map((one) => one.asset)
  /** How well a product goes with the style and with what is chosen already. */
  const score = ({ roomFacts, dimensions }: Known<AssetInput>) => {
    const shared = (other: Known<AssetInput>) =>
      (roomFacts.collection && roomFacts.collection === other.roomFacts.collection ? 3 : 0) +
      (roomFacts.pairsWith.includes(other.roomFacts.productType ?? '') ? 1 : 0) +
      (roomFacts.materials.some((one) => other.roomFacts.materials.includes(one)) ? 1 : 0)
    const size = (dimensions?.[0] ?? 0) * (dimensions?.[2] ?? 0)
    return (
      roomFacts.materials.filter((one) => style?.preferredMaterials.includes(one)).length * 2 +
      chosen.reduce((sum, other) => sum + shared(other), 0) +
      // Of two that suit equally, the larger one: a small sofa in a big room looks lost.
      Math.min(1, size / (outline.area * 0.25))
    )
  }
  const cost = (id: string) => priceOf(id)
  const limited = budgetPence !== null
  let left = (budgetPence ?? Number.POSITIVE_INFINITY) - (feature?.pence ?? 0)
  const offered = (type: string) =>
    products.filter(
      (asset) => asset.roomFacts.productType === type && (!limited || cost(asset.id) !== null),
    )
  const cheapest = (type: string) =>
    Math.min(Number.POSITIVE_INFINITY, ...offered(type).map((asset) => cost(asset.id) ?? 0))

  /** Put in one piece, or say why not. The price is kept within what is left after what must still come. */
  function add(
    type: string,
    reserved: number,
    same?: Known<AssetInput>,
  ): Known<AssetInput> | string {
    const ranked = offered(type).sort((a, b) => score(b) - score(a) || a.id.localeCompare(b.id))
    if (!ranked.length)
      return products.some((asset) => asset.roomFacts.productType === type)
        ? 'none of them has a price yet'
        : style
          ? `nothing approved in ${style.name} yet`
          : 'nothing approved in the catalogue yet'
    const turn = variant % ranked.length
    const choices = same ? [same] : [...ranked.slice(turn), ...ranked.slice(0, turn)]
    const affordable = choices.filter((asset) => (cost(asset.id) ?? 0) <= left - reserved)
    if (!affordable.length) return 'over the budget'
    let reason = 'no clear place for it'
    for (const asset of affordable) {
      let node: ItemNode | null = null
      const places = placesFor(asset)
      if (!places.length) reason = 'it has to be placed by hand'
      for (const place of places) {
        const here = assetOn(asset, place)
        if (place === 'wall' || place === 'ceiling') {
          const made = hang(here, type)
          if (typeof made === 'string') reason = made
          else node = made
        } else if (place === 'table') {
          node = onTable(here)
          if (!node) reason = NO_TOP
        } else {
          const spot = levelId ? spotFor(here, type) : null
          if (!spot) {
            reason = 'no clear place for it'
            continue
          }
          const box = itemPlanAabb([spot.at.x, 0, spot.at.z], here.dimensions, spot.spin)
          node = item(here, levelId!, [spot.at.x, 0, spot.at.z], spot.spin)
          placed.push({ id: node.id, asset: here, type, box, ...spot })
          if (type !== 'rug') standing.push(box)
          kept.push(...[frontOf(here, type, spot)].flatMap((zone) => zone ?? []))
        }
        if (node) break
      }
      if (!node) continue
      const pence = cost(asset.id)
      result.items.push({ node, type, name: asset.name, pence })
      if (pence === null) result.unpriced++
      result.pence += pence ?? 0
      left -= pence ?? 0
      chosen.push(asset)
      return asset
    }
    return reason
  }

  const wanted = needs
    .filter((one) => one.surface === 'object' && one.productType !== covered)
    .sort((a, b) => rank(a.productType) - rank(b.productType))
    .map((one) => {
      const already = have.get(one.productType) ?? 0
      return { ...one, min: Math.max(0, one.min - already), max: Math.max(0, one.max - already) }
    })
  // What the room cannot do without, then its finishes, then the rest while there is money and space.
  const must = wanted.flatMap((one) => Array.from({ length: one.min }, () => one.productType))
  const lastOf = new Map<string, Known<AssetInput>>()
  const failed = new Set<string>()
  for (const [i, type] of must.entries()) {
    if (failed.has(type)) continue
    const reserved = limited
      ? must
          .slice(i + 1)
          .map(cheapest)
          .filter(Number.isFinite)
          .reduce((sum, pence) => sum + pence, 0)
      : 0
    const got = add(type, reserved, lastOf.get(type))
    if (typeof got === 'string') {
      failed.add(type)
      result.skipped.push({ what: plain(type), reason: got })
    } else lastOf.set(type, got)
  }
  const essentials = result.items.map((one) => one.type)

  if (style && materials) {
    const looks = fillable(materials).filter((one) => suits(one.roomFacts))
    const wantedSurfaces = needs.filter((one) => one.surface !== 'object' && one.min > 0)
    for (const surface of ['wall', 'floor', 'ceiling'] as const) {
      const need = wantedSurfaces.find((one) => one.surface === surface)
      if (!need) continue
      // The lightest colour of the palette for the ceiling, the next for the walls.
      const palette = [...style.palette].sort((a, b) => light(b) - light(a))
      const aim = palette[surface === 'ceiling' ? 0 : Math.min(1, palette.length - 1)]
      const found = looks
        .filter(
          (one) =>
            one.roomFacts.productType === need.productType &&
            one.surfaces?.includes(surface as never),
        )
        .sort(
          (a, b) =>
            b.roomFacts.materials.filter((m) => style.preferredMaterials.includes(m)).length -
              a.roomFacts.materials.filter((m) => style.preferredMaterials.includes(m)).length ||
            apart(a.previewColor, aim) - apart(b.previewColor, aim) ||
            a.id.localeCompare(b.id),
        )
      const pence = finishPence(surface)
      const unknown = limited && pence === null
      if (!found.length || unknown || (pence ?? 0) > left) {
        const reason = !found.length
          ? `nothing approved in ${style.name} yet`
          : unknown
            ? 'it has no price yet'
            : 'over the budget'
        result.skipped.push({
          what: need.productType === 'paint' ? `${surface} paint` : plain(need.productType),
          reason,
        })
        continue
      }
      result.finishes.push({ surface, material: found[variant % found.length]!, pence })
      if (pence === null) result.unpriced++
      result.pence += pence ?? 0
      left -= pence ?? 0
    }
  }

  for (const one of wanted) {
    if (failed.has(one.productType)) continue
    // A pair of bedside tables is usual; a second sofa or bed is not, unless it is asked for.
    const usual = [
      'bedside_table',
      'table_lamp',
      'wall_light',
      'dining_chair',
      'bar_stool',
      'cabinet',
      'basin',
    ].includes(one.productType)
      ? one.max
      : Math.min(one.max, Math.max(one.min, have.get(one.productType) ? 0 : 1))
    for (let count = one.min; count < usual; count++) {
      const got = add(one.productType, 0, lastOf.get(one.productType))
      if (typeof got === 'string') {
        if (!count && !touches.includes(one)) result.skipped.push({ what: plain(one.productType), reason: got })
        break
      }
      lastOf.set(one.productType, got)
    }
  }
  // What had no table to stand on may have one now that the rest of the room is in.
  for (const miss of result.skipped.filter((one) => one.reason === NO_TOP)) {
    const type = must.find((one) => plain(one) === miss.what)
    if (type && typeof add(type, 0) !== 'string')
      result.skipped.splice(result.skipped.indexOf(miss), 1)
  }
  return { ...result, essentials }
}

const rgb = (hex: string | undefined) => {
  const match = /^#([0-9a-f]{6})$/i.exec(hex ?? '')
  const value = match ? Number.parseInt(match[1]!, 16) : 0xffffff
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255] as const
}
const light = (hex: string) =>
  rgb(hex).reduce((sum, one, i) => sum + one * [0.3, 0.59, 0.11][i]!, 0)
const apart = (a: string | undefined, b: string | undefined) => {
  const [x, y] = [rgb(a), rgb(b)]
  return Math.hypot(...x.map((one, i) => one - y[i]!))
}
