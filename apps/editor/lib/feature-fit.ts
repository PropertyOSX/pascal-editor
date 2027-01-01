import type { AnyNode } from '@pascal-app/core'
import {
  collectDoorKeepouts,
  itemNodePlanAabb,
  type PlanAabb,
  proceduralNodePlanAabb,
} from '@pascal-app/core/agent-operations'
import {
  evaluateRecipe,
  ProceduralItemNode,
  parseRecipe,
  type Recipe,
  validateProceduralRelations,
} from '@pascal-app/core/procedural-items'
import { type RoomWall, roomWalls } from './artwork-on-wall'
import { type FittedFeature, featureRefOf } from './feature'
import { headroomOver } from './room-loft'
import type { RoomPlan, RoomSize } from './room-resize'
import { roomOutline, type ShapedRoom } from './room-shape'

// Fitting a feature to a wall. It is made to the clear width it is given: parts are added, taken
// away or trimmed by its own drawing, and nothing is ever stretched. Where it cannot be made, it says why.

type Nodes = Readonly<Record<string, AnyNode | undefined>>
type Room = ShapedRoom & { height: number }
type Span = { from: number; to: number }
/** Something in the way, as seen facing the wall: along it, out from it, and up from the floor. */
type Block = { x: Span; out: Span; up: Span }

/** Room left for the frame round a door or window. */
const FRAME = 0.05
/** Furniture pushed right back against a wall may stand this far into a thin feature. */
const BACKED_UP = 0.05
const SNUG = 0.002

export type FeatureFit =
  | { ok: true; node: ProceduralItemNode; width: number; height: number }
  | { ok: false; reason: string }

const metres = (value: number) => `${(Math.round(value * 100) / 100).toFixed(2)} m`
const meets = (a: Span, b: Span) => a.from < b.to - 1e-6 && b.from < a.to - 1e-6

/** A plan rectangle as it lies in front of a wall. */
export function beforeWall(wall: RoomWall, box: PlanAabb): { x: Span; out: Span } {
  const corners = [
    [box.minX, box.minZ],
    [box.maxX, box.minZ],
    [box.maxX, box.maxZ],
    [box.minX, box.maxZ],
  ].map(([x, z]) => [x! - wall.corner.x, z! - wall.corner.z] as const)
  const along = corners.map(([x, z]) => x * wall.right.x + z * wall.right.z)
  const out = corners.map(([x, z]) => x * wall.normal.x + z * wall.normal.z)
  return {
    x: { from: Math.min(...along), to: Math.max(...along) },
    out: { from: Math.min(...out), to: Math.max(...out) },
  }
}

/** What a feature on this wall has to keep clear of: openings, doors, and what already hangs there. */
function blocksOn(wall: RoomWall, room: Room, nodes: Nodes, ignore: ReadonlySet<string>): Block[] {
  const blocks: Block[] = wall.holes.map((hole) => ({
    x: { from: hole.x - FRAME, to: hole.x + hole.w + FRAME },
    out: { from: 0, to: 99 },
    up: { from: hole.y - FRAME, to: hole.y + hole.h + FRAME },
  }))
  const all = Object.values(nodes).filter((node): node is AnyNode => !!node)
  // A deep feature in a corner must not stand across a window or door of the wall beside it either.
  for (const other of roomWalls(nodes, room)) {
    if (other.index === wall.index) continue
    for (const hole of other.holes) {
      const at = (along: number) => [
        other.corner.x + other.right.x * along,
        other.corner.z + other.right.z * along,
      ]
      const [a, b] = [at(hole.x), at(hole.x + hole.w)]
      blocks.push({
        ...beforeWall(wall, {
          minX: Math.min(a[0]!, b[0]!) - FRAME,
          maxX: Math.max(a[0]!, b[0]!) + FRAME,
          minZ: Math.min(a[1]!, b[1]!) - FRAME,
          maxZ: Math.max(a[1]!, b[1]!) + FRAME,
        }),
        up: { from: hole.y, to: hole.y + hole.h },
      })
    }
  }
  for (const door of collectDoorKeepouts(all))
    if (door.wallId !== wall.id)
      blocks.push({ ...beforeWall(wall, door.aabb), up: { from: 0, to: door.height } })
  for (const node of all) {
    if (ignore.has(node.id)) continue
    if (node.type === 'item' && node.parentId === wall.id) {
      const [wide = 0, tall = 0] = node.asset.dimensions ?? []
      const middle = (node.position[0] - wall.start) * wall.along
      const foot = node.position[1] - wall.floor
      blocks.push({
        x: { from: middle - wide / 2, to: middle + wide / 2 },
        out: { from: 0, to: 99 },
        up: { from: foot, to: foot + tall },
      })
    }
    if (node.type === 'procedural-item') {
      const box = planBoxOf(node, nodes)
      if (box) blocks.push({ ...beforeWall(wall, box), up: { from: 0, to: 99 } })
    }
  }
  return blocks
}

/** The floor a placed feature covers, seen from above. */
export function planBoxOf(node: AnyNode, nodes: Nodes): PlanAabb | null {
  if (node.type !== 'procedural-item') return null
  const wall = node.wallId ? nodes[node.wallId] : undefined
  if (wall?.type !== 'wall') return proceduralNodePlanAabb(node)
  const built = evaluateRecipe(node.recipe, node.parameters)
  const anchor = built.surfaces.find((one) => one.id === node.recipe.mounting?.reference)
  const length = Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1])
  const run = [(wall.end[0] - wall.start[0]) / length, (wall.end[1] - wall.start[1]) / length]
  const sign = node.side === 'back' ? -1 : 1
  const face = (wall.thickness ?? 0.1) / 2
  const points = [built.min, built.max].flatMap((a) =>
    [built.min, built.max].map((b) => {
      const u = node.position[0] + sign * (a[0] - (anchor?.position[0] ?? 0))
      const v = sign * (face + b[2] - (anchor?.position[2] ?? 0) + node.position[2])
      return [
        wall.start[0] + run[0]! * u - run[1]! * v,
        wall.start[1] + run[1]! * u + run[0]! * v,
      ] as const
    }),
  )
  return {
    minX: Math.min(...points.map((p) => p[0])),
    maxX: Math.max(...points.map((p) => p[0])),
    minZ: Math.min(...points.map((p) => p[1])),
    maxZ: Math.max(...points.map((p) => p[1])),
  }
}

/** The parts of a wall left between what is in the way, widest first. */
function clearSpans(width: number, blocked: readonly Span[]): Span[] {
  const spans: Span[] = []
  let from = 0
  for (const one of [...blocked].sort((a, b) => a.from - b.from)) {
    if (one.from > from) spans.push({ from, to: Math.min(width, one.from) })
    from = Math.max(from, one.to)
  }
  if (from < width) spans.push({ from, to: width })
  return spans
    .filter((one) => one.to - one.from > 1e-6)
    .sort((a, b) => b.to - b.from - (a.to - a.from))
}

/** The range a size may be made in: what the business allows, within what the drawing can do. */
function range(feature: FittedFeature, recipe: Recipe, key: 'width' | 'height') {
  const setting = recipe.parameters.find((one) => one.id === key)!
  const { min, max } = feature.limitsMm[key]
  return {
    min: Math.max(setting.min, (min ?? 0) / 1000),
    max: Math.min(setting.max, (max ?? 0) / 1000),
    /** The largest step that is not over the space there is. */
    make: (space: number) => {
      const steps = Math.floor((space - setting.min) / setting.step + 1e-6)
      return Number((setting.min + steps * setting.step).toFixed(6))
    },
  }
}

export function fitFeature({
  feature,
  recipe = parseRecipe(feature.recipe),
  wall,
  room,
  nodes,
  slots = {},
  replacing,
}: {
  feature: FittedFeature
  recipe?: Recipe
  wall: RoomWall
  room: Room
  nodes: Nodes
  slots?: Record<string, string>
  /** The same feature already there, which makes way for this one and keeps its place. */
  replacing?: { id: string; near?: number }
}): FeatureFit {
  const no = (reason: string): FeatureFit => ({ ok: false, reason })
  if (recipe.mounting?.attachTo !== 'wall-side')
    return no('This feature does not stand against a wall, so it is placed for you by our team.')
  const width = range(feature, recipe, 'width')
  const height = range(feature, recipe, 'height')
  if (width.min > width.max || height.min > height.max)
    return no('This feature has no usable size.')
  if (wall.height < height.min - 1e-6)
    return no(
      `Needs a ceiling of at least ${metres(height.min)}; this wall is ${metres(wall.height)}.`,
    )

  const face = roomOutline(room).faces[wall.index]!
  const tall = height.make(Math.min(height.max, wall.height))
  let built: ReturnType<typeof evaluateRecipe>
  try {
    // Only its depth and how high it stands are wanted yet; neither goes by its width.
    built = evaluateRecipe(recipe, { height: tall })
  } catch {
    return no('This feature cannot be made at this height.')
  }
  const reach = (from: typeof built) => {
    const anchor = from.surfaces.find((one) => one.id === recipe.mounting?.reference)!
    return { anchor, out: from.max[2] - anchor.position[2] }
  }
  const standing = { from: built.min[1], to: built.max[1] }
  const out = { from: 0, to: reach(built).out }
  const blocks = blocksOn(wall, room, nodes, new Set(replacing ? [replacing.id] : []))
  const spans = clearSpans(
    wall.width,
    blocks.filter((one) => meets(one.out, out) && meets(one.up, standing)).map((one) => one.x),
  )
  const near = replacing?.near
  const own =
    near === undefined ? undefined : spans.find((one) => one.from <= near && near <= one.to)
  const widest = own ?? spans[0]
  const space = widest ? widest.to - widest.from : 0
  if (!widest || space < width.min - 1e-6)
    return no(
      `Needs ${metres(width.min)} of clear wall; the widest clear part here is ${metres(space)}.`,
    )

  const wide = width.make(Math.min(width.max, space))
  const left = widest.from + (space - wide) / 2
  const headroom = headroomOver(room, face.from, face.to, left, left + wide)
  const high = height.make(Math.min(tall, headroom))
  if (high < height.min - 1e-6)
    return no(`Needs ${metres(height.min)} of height all along; the ceiling slopes too low here.`)
  try {
    built = evaluateRecipe(recipe, { width: wide, height: high })
  } catch {
    return no('This feature cannot be made at this size.')
  }
  const { anchor, out: deep } = reach(built)
  // The drawing has to come out the size it was asked for, or it would not be what is delivered.
  if (built.dimensions[0] > wide + SNUG || built.max[1] > high + SNUG)
    return no('This feature comes out larger than the space for it.')
  const depth = feature.limitsMm.depth
  if (depth.max !== null && deep * 1000 > depth.max + 1)
    return no('This feature comes out deeper than it may be made.')

  const middle = left + wide / 2
  const covered: Span = { from: left, to: left + wide }
  for (const node of Object.values(nodes)) {
    if (node?.type !== 'item' || node.asset.attachTo) continue
    const box = itemNodePlanAabb(node)
    if (!box || nodes[node.parentId ?? '']?.type !== 'level') continue
    const seen = beforeWall(wall, box)
    // A rug lies under it, and a sofa pushed back stands against it.
    if ((node.asset.dimensions?.[1] ?? 1) < 0.05) continue
    if (meets(seen.x, covered) && seen.out.from < deep - BACKED_UP && seen.out.to > 0)
      return no(
        `${node.name?.trim() || node.asset.name || 'Something'} is in the way. Move it first.`,
      )
  }

  const sign = wall.face === 'a' ? 1 : -1
  const centre = (built.min[0] + built.max[0]) / 2
  const parsed = ProceduralItemNode.safeParse({
    name: feature.name,
    parentId: wall.id,
    recipe,
    parameters: { width: wide, height: high },
    slots,
    wallId: wall.id,
    side: wall.face === 'a' ? 'front' : 'back',
    position: [
      wall.start + wall.along * middle + sign * (anchor.position[0] - centre),
      wall.floor + anchor.position[1],
      0,
    ],
    metadata: { feature: { id: feature.id, version: feature.version } },
  })
  if (!parsed.success) return no('This feature cannot be made at this size.')
  try {
    validateProceduralRelations(parsed.data, nodes as never)
  } catch {
    return no('This feature does not fit this wall.')
  }
  return { ok: true, node: parsed.data, width: wide, height: high }
}

/** A placed feature as the one it was made from, for making it again at another size. */
function madeAgain(
  node: ProceduralItemNode,
  feature: FittedFeature | undefined,
): { feature: FittedFeature; recipe: Recipe } {
  const ref = featureRefOf(node)!
  const any = { min: 0, max: 99_000 }
  return {
    recipe: node.recipe,
    feature:
      feature && feature.version === ref.version
        ? feature
        : // No longer published as it was: its own drawing still says what sizes it can be.
          ({
            ...ref,
            name: node.name ?? 'Feature',
            limitsMm: { width: any, height: any, depth: { min: null, max: null } },
          } as FittedFeature),
  }
}

/**
 * Every feature in the room made again for its wall at the room's new size, written into the same
 * plan. One that cannot be made there stops the change, as a door that would not fit does.
 */
export function refitFeatures(
  nodes: Nodes,
  plan: RoomPlan,
  current: Room,
  next: Room & RoomSize,
  features: readonly FittedFeature[],
): RoomPlan {
  const placed = Object.values(nodes).filter(
    (node): node is ProceduralItemNode & AnyNode => !!node && !!featureRefOf(node),
  )
  if (!placed.length) return plan
  const after: Record<string, AnyNode | undefined> = { ...nodes }
  for (const node of plan.create) after[node.id] = node as never
  for (const { id, data } of plan.update) after[id] = { ...after[id], ...data } as AnyNode
  for (const id of plan.remove) delete after[id]
  for (const { id } of placed) delete after[id]
  const before = roomWalls(nodes, current)
  const walls = roomWalls(after, next)
  const update = plan.update.filter(({ id }) => !placed.some((node) => node.id === id))
  for (const node of placed) {
    const from = before.find((wall) => wall.id === node.wallId)
    const moved = plan.update.find(({ id }) => id === node.id)?.data.parentId
    const wall = walls.find((one) => one.id === (moved ?? node.wallId))
    const middle = from ? (node.position[0] - from.start) * from.along : 0
    const near = from && wall ? (middle / from.width) * wall.width : undefined
    const feature = features.find((one) => one.id === featureRefOf(node)!.id)
    const fit = wall
      ? fitFeature({
          ...madeAgain(node, feature),
          wall,
          room: next,
          nodes: after,
          slots: node.slots,
          replacing: { id: node.id, near },
        })
      : ({ ok: false, reason: 'Its wall would be gone.' } as const)
    if (!fit.ok)
      throw new Error(`${node.name ?? 'A feature'} would not fit. ${fit.reason} Take it out first.`)
    const data = {
      parentId: fit.node.parentId,
      wallId: fit.node.wallId,
      side: fit.node.side,
      position: fit.node.position,
      parameters: { ...node.parameters, ...fit.node.parameters },
    }
    update.push({ id: node.id, data })
    after[node.id] = { ...node, ...data } as AnyNode
  }
  return { ...plan, update }
}
