import { describe, expect, test } from 'bun:test'
import { type AnyNode, ItemNode } from '@pascal-app/core'
import { evaluateRecipe } from '@pascal-app/core/procedural-items'
import { roomWalls } from './artwork-on-wall'
import { priceFeature, readFeature } from './feature'
import { fitFeature, planBoxOf, refitFeatures } from './feature-fit'
import { TV_WALL, WARDROBE } from './fixtures/features'
import { type NewRoom, newRoom, type RoomInfo } from './property-rooms'
import { blankRoom } from './property-scenes'
import { roomLevelId } from './room-level'
import { planRoomResize } from './room-resize'

const ORIGIN = 'https://cocoon.example.com'
const tv = readFeature(TV_WALL, ORIGIN)!
const wardrobe = readFeature(WARDROBE, ORIGIN)!
type Fittings = Parameters<typeof blankRoom>[1]
type Nodes = Record<string, AnyNode>

function room(size: Omit<NewRoom, 'name' | 'fittings'>, fittings?: Fittings) {
  const info: RoomInfo = { ...newRoom.parse(size), number: 1 }
  const graph = blankRoom(info, fittings)
  const nodes = graph.nodes as unknown as Nodes
  return { info, nodes, walls: roomWalls(nodes, info), siteId: graph.rootNodeIds[0]! }
}
const door = (face: string, from: number) =>
  ({ kind: 'door', face, from, width: 0.9, height: 2.1, sill: 0 }) as never
const windowAt = (face: string, from: number, width: number) =>
  ({ kind: 'window', face, from, width, height: 1.2, sill: 0.9 }) as never
const sofa = (x: number, z: number) =>
  ItemNode.parse({
    name: 'Sofa',
    asset: {
      id: 's',
      name: 'Sofa',
      category: 'furniture',
      src: '/s.glb',
      thumbnail: '',
      dimensions: [2, 0.8, 0.9],
    },
    position: [x, 0, z],
  })

describe('fitting a feature to a wall', () => {
  test('makes it wall to wall and floor to ceiling, adding slats and never widening one', () => {
    for (const [width, slats] of [
      [2.4, 40],
      [3, 50],
      [3.65, 61],
      [6, 100],
    ] as const) {
      const { info, nodes, walls } = room({ width, length: 4, height: 2.4 })
      const fit = fitFeature({ feature: tv, wall: walls[0]!, room: info, nodes })
      if (!fit.ok) throw new Error(fit.reason)
      expect([fit.width, fit.height]).toEqual([width, 2.4])
      const made = evaluateRecipe(fit.node.recipe, fit.node.parameters)
      const each = made.shapes.filter((shape) => shape.partId === 'slats')
      expect(Math.abs(each.length - slats)).toBeLessThanOrEqual(1)
      expect(new Set(each.map((shape) => shape.size[0]))).toEqual(new Set([0.04]))
      // The unit in the middle is a real product and keeps its size on every wall.
      expect(made.shapes.find((shape) => shape.partId === 'unit')!.size[0]).toBe(1.8)
    }
  })

  test('stands on the room side of every wall, inside the room', () => {
    const { info, nodes, walls } = room({ width: 4, length: 5, height: 2.4 })
    for (const wall of walls) {
      const fit = fitFeature({ feature: wardrobe, wall, room: info, nodes })
      if (!fit.ok) throw new Error(fit.reason)
      const box = planBoxOf(fit.node as AnyNode, nodes)!
      expect(box.minX).toBeGreaterThan(-2.001)
      expect(box.maxX).toBeLessThan(2.001)
      expect(box.minZ).toBeGreaterThan(-2.501)
      expect(box.maxZ).toBeLessThan(2.501)
      const across = Math.abs(wall.normal.x) > 0.5
      expect(across ? box.maxZ - box.minZ : box.maxX - box.minX).toBeCloseTo(wall.width, 2)
    }
  })

  test('keeps clear of a door and a window on its wall, and uses the widest part left', () => {
    const { info, nodes, walls } = room({ width: 5, length: 4, height: 2.4 }, [door('n', 0.3)])
    const fit = fitFeature({ feature: tv, wall: walls[0]!, room: info, nodes })
    if (!fit.ok) throw new Error(fit.reason)
    expect(fit.width).toBeCloseTo(5 - 1.25, 1)
    const glazed = room({ width: 5, length: 4, height: 2.4 }, [windowAt('n', 1.5, 2)])
    const refused = fitFeature({
      feature: tv,
      wall: glazed.walls[0]!,
      room: glazed.info,
      nodes: glazed.nodes,
    })
    expect(refused).toEqual({
      ok: false,
      reason: 'Needs 2.00 m of clear wall; the widest clear part here is 1.45 m.',
    })
  })

  test('a deep wardrobe stops short of a door or window round the corner', () => {
    const { info, nodes, walls } = room({ width: 4, length: 4, height: 2.4 }, [
      windowAt('e', 0.5, 1),
    ])
    const fit = fitFeature({ feature: wardrobe, wall: walls[0]!, room: info, nodes })
    if (!fit.ok) throw new Error(fit.reason)
    expect(fit.width).toBeLessThan(4)
    expect(fitFeature({ feature: tv, wall: walls[0]!, room: info, nodes })).toMatchObject({
      width: 4,
    })
  })

  test('is refused outside the sizes it may be made in, in plain words', () => {
    const narrow = room({ width: 1.5, length: 4, height: 2.4 })
    expect(
      fitFeature({ feature: tv, wall: narrow.walls[0]!, room: narrow.info, nodes: narrow.nodes }),
    ).toMatchObject({ ok: false })
    const low = room({ width: 4, length: 4, height: 2 })
    expect(
      fitFeature({ feature: tv, wall: low.walls[0]!, room: low.info, nodes: low.nodes }),
    ).toEqual({
      ok: false,
      reason: 'Needs a ceiling of at least 2.10 m; this wall is 2.00 m.',
    })
    const tall = room({ width: 7, length: 4, height: 3.5 })
    const fit = fitFeature({
      feature: tv,
      wall: tall.walls[0]!,
      room: tall.info,
      nodes: tall.nodes,
    })
    expect(fit).toMatchObject({ ok: true, width: 6, height: 3 })
  })

  test('names furniture that is in the way, and two features never share a place', () => {
    const { info, nodes, walls } = room({ width: 4, length: 4, height: 2.4 })
    const level = roomLevelId(nodes as never)!
    const seat = { ...sofa(0, -1.5), parentId: level } as AnyNode
    const fit = fitFeature({
      feature: wardrobe,
      wall: walls[0]!,
      room: info,
      nodes: { ...nodes, [seat.id]: seat },
    })
    expect(fit).toEqual({ ok: false, reason: 'Sofa is in the way. Move it first.' })
    const first = fitFeature({ feature: wardrobe, wall: walls[0]!, room: info, nodes })
    if (!first.ok) throw new Error(first.reason)
    const filled = { ...nodes, [first.node.id]: first.node as AnyNode }
    expect(fitFeature({ feature: tv, wall: walls[0]!, room: info, nodes: filled }).ok).toBe(false)
    const side = fitFeature({ feature: wardrobe, wall: walls[1]!, room: info, nodes: filled })
    expect(side).toMatchObject({ ok: true })
    if (side.ok) expect(side.width).toBeLessThan(3.45)
  })
})

describe('changing the room size', () => {
  const resize = (
    from: ReturnType<typeof room>,
    nodes: Nodes,
    next: { width: number; length: number; height: number },
  ) =>
    refitFeatures(
      nodes,
      planRoomResize({
        nodes: nodes as never,
        siteId: from.siteId,
        levelId: roomLevelId(nodes as never)!,
        current: from.info,
        next,
        newId: (type) => `${type}_new`,
      }),
      from.info,
      next,
      [tv],
    )
  const withWall = () => {
    const from = room({ width: 3, length: 4, height: 2.4 })
    const fit = fitFeature({
      feature: tv,
      wall: from.walls[0]!,
      room: from.info,
      nodes: from.nodes,
    })
    if (!fit.ok) throw new Error(fit.reason)
    return { from, id: fit.node.id, nodes: { ...from.nodes, [fit.node.id]: fit.node as AnyNode } }
  }

  test('makes the feature again at the new size', () => {
    const { from, id, nodes } = withWall()
    const write = resize(from, nodes, { width: 4.2, length: 4, height: 2.6 }).update.filter(
      (one) => one.id === id,
    )
    expect(write).toHaveLength(1)
    expect(write[0]!.data.parameters).toEqual({ width: 4.2, height: 2.6 })
  })

  test('is stopped, with the reason, when the feature could not be made there', () => {
    const { from, nodes } = withWall()
    expect(() => resize(from, nodes, { width: 1.8, length: 4, height: 2.4 })).toThrow(
      'Slatted TV wall would not fit. Needs 2.00 m of clear wall; the widest clear part here is 1.80 m. Take it out first.',
    )
  })
})

describe('pricing a feature', () => {
  const at = (width: number, height: number, slots = {}) => {
    const { info, nodes, walls } = room({ width, length: 4, height })
    const fit = fitFeature({ feature: tv, wall: walls[0]!, room: info, nodes, slots })
    if (!fit.ok) throw new Error(fit.reason)
    return fit.node
  }

  test('counts parts, adds waste, buys whole packs, adds VAT where it is not in, and adds fitting', () => {
    const node = at(3, 2.4)
    const slats = evaluateRecipe(node.recipe, node.parameters).shapes.filter(
      (one) => one.partId === 'slats',
    ).length
    const price = priceFeature(tv, node)
    // 3 x 2.4 = 7.2 m2 + 10% = 7.92, in packs of 2.88: three. Slats: whole 2.4 m lengths, 5% over, plus VAT.
    const lengths = Math.ceil((slats * 2.4 * 1.05) / 2.4 - 1e-9)
    expect(price.materials.map((one) => one.packs)).toEqual([3, lengths, 1])
    expect(price.pence).toBe(3 * 3000 + lengths * 600 + 45000 + 8 * 4500)
  })

  test('a wider wall costs more because it takes more, not by stretching a price', () => {
    expect(priceFeature(tv, at(4, 2.4)).pence!).toBeGreaterThan(priceFeature(tv, at(3, 2.4)).pence!)
  })

  test('has no price when any part, the fitting or the VAT basis is not known', () => {
    const node = at(3, 2.4)
    const without = (change: object) => priceFeature({ ...tv, ...change } as never, node).pence
    expect(without({ fitting: { ...tv.fitting, rate: null } })).toBeNull()
    expect(without({ materials: [] })).toBeNull()
    const [board, ...rest] = tv.materials
    for (const broken of [
      { offer: null },
      { offer: { ...board!.offer!, vatIncluded: null } },
      { offer: { ...board!.offer!, unit: 'each' } },
      { wastagePercent: null },
      { quantity: null },
      { shapeId: 'gone' },
    ])
      expect(without({ materials: [{ ...board, ...broken }, ...rest] })).toBeNull()
  })

  test('a finish keeps the price only when every finish offered costs the same', () => {
    const node = at(3, 2.4, { slat: 'library:propertyos-oak' })
    expect(priceFeature(tv, node, () => 'same').pence).not.toBeNull()
    expect(priceFeature(tv, node, (id) => id).pence).toBeNull()
    expect(priceFeature(tv, at(3, 2.4, { slat: 'library:other' }), () => 'same').pence).toBeNull()
  })
})

describe('reading a published feature', () => {
  test('keeps one the studio can draw and refuses one it cannot', () => {
    expect(tv.name).toBe('Slatted TV wall')
    for (const broken of [
      { recipe: null },
      { recipe: { ...TV_WALL.recipe, parts: [] } },
      { recipe: { ...TV_WALL.recipe, parameters: TV_WALL.recipe.parameters.slice(0, 1) } },
      { limitsMm: { ...TV_WALL.limitsMm, width: { min: null, max: null } } },
      { id: undefined },
    ])
      expect(readFeature({ ...TV_WALL, ...broken }, ORIGIN)).toBeNull()
  })

  test('drops pictures that are not served from Cocoon', () => {
    const pictures = [
      { url: `${ORIGIN}/api/catalogue/feature-picture/1`, alt: 'ours' },
      { url: 'https://evil.example.com/x.png', alt: 'not ours' },
    ]
    expect(readFeature({ ...TV_WALL, pictures }, ORIGIN)!.pictures.map((one) => one.alt)).toEqual([
      'ours',
    ])
  })
})
