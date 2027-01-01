import { describe, expect, test } from 'bun:test'
import type { AnyNode, AssetInput, ItemNode, MaterialCatalogItem } from '@pascal-app/core'
import { aabbsOverlap, collectDoorKeepouts, itemPlanAabb } from '@pascal-app/core/agent-operations'
import { designRoom, fillable } from './auto-room'
import { type NewRoom, newRoom, type RoomInfo } from './property-rooms'
import { blankRoom } from './property-scenes'
import type { StudioStyle } from './ready-design'

const PRICES: Record<string, number> = {}
function product(
  id: string,
  productType: string,
  dimensions: [number, number, number],
  more: { pence?: number; attachTo?: string; fillable?: boolean } & Record<string, unknown> = {},
): AssetInput {
  const { pence, attachTo, fillable: ready = true, ...facts } = more
  if (pence !== undefined) PRICES[id] = pence
  return {
    id,
    name: id,
    category: 'furniture',
    src: '/x.glb',
    thumbnail: '',
    dimensions,
    ...(attachTo ? { attachTo } : {}),
    design: {
      productType,
      roomTypes: [],
      styles: ['warm'],
      collection: null,
      colours: [],
      materials: [],
      placement: 'against_wall',
      clearanceMm: { front: null, back: null, left: null, right: null },
      fixingHeightMm: null,
      pairsWith: [],
      readiness: { fillable: ready },
      ...facts,
    },
  } as unknown as AssetInput
}
const CATALOGUE = [
  product('sofa', 'sofa', [2.1, 0.8, 0.9], { pence: 90000 }),
  product('sofa-dear', 'sofa', [2.4, 0.8, 1], { pence: 250000, materials: ['linen'] }),
  product('coffee', 'coffee_table', [1, 0.4, 0.6], { pence: 30000, placement: 'free_standing' }),
  product('tv', 'tv_unit', [1.6, 0.5, 0.4], { pence: 40000 }),
  product('chair', 'armchair', [0.8, 0.9, 0.8], { pence: 50000 }),
  product('rug', 'rug', [2.4, 0.02, 1.7], { pence: 20000, placement: 'free_standing' }),
  product('bed', 'bed', [1.6, 1.1, 2.1], { pence: 80000 }),
  product('bedside', 'bedside_table', [0.45, 0.55, 0.4], { pence: 15000 }),
  product('robe', 'wardrobe', [1.5, 2.1, 0.6], { pence: 70000 }),
  product('table', 'dining_table', [1.8, 0.75, 0.9], { pence: 60000, placement: 'free_standing' }),
  product('diner', 'dining_chair', [0.45, 0.9, 0.5], { pence: 9000, placement: 'free_standing' }),
  product('mirror', 'mirror', [0.6, 0.9, 0.04], {
    pence: 8000,
    placement: 'wall_hung',
    attachTo: 'wall-side',
  }),
  product('console', 'console_table', [1.1, 0.8, 0.35], { pence: 22000 }),
]
const priceOf = (id: string) => PRICES[id] ?? null

function room(size: Omit<NewRoom, 'name' | 'fittings'>, fittings: unknown[] = []) {
  const info: RoomInfo = { ...newRoom.parse(size), number: 1 }
  return {
    room: info,
    nodes: blankRoom(info, fittings as never).nodes as unknown as Record<string, AnyNode>,
  }
}
const door = (face: string, from: number) => ({
  kind: 'door',
  face,
  from,
  width: 0.8,
  height: 2,
  sill: 0,
})
const glass = (face: string, from: number, width: number) => ({
  kind: 'window',
  face,
  from,
  width,
  height: 1.2,
  sill: 0.9,
})
const boxOf = (node: ItemNode) =>
  itemPlanAabb(node.position, node.asset.dimensions, node.rotation[1])
const types = (made: ReturnType<typeof designRoom>) => made.items.map((one) => one.type)

const WARM: StudioStyle = {
  id: 's',
  code: 'warm',
  name: 'Warm',
  description: '',
  palette: ['#E6DFD2', '#775B43', '#F5F1E9'],
  preferredMaterials: ['linen'],
  rooms: [
    {
      roomType: 'living_room',
      requirements: [
        { productType: 'sofa', surface: 'object', min: 1, max: 2 },
        { productType: 'coffee_table', surface: 'object', min: 1, max: 1 },
        { productType: 'tv_unit', surface: 'object', min: 0, max: 1 },
        { productType: 'armchair', surface: 'object', min: 0, max: 2 },
        { productType: 'paint', surface: 'wall', min: 1, max: 2 },
        { productType: 'floor_finish', surface: 'floor', min: 1, max: 1 },
        { productType: 'paint', surface: 'ceiling', min: 1, max: 1 },
      ],
    },
  ],
}

describe('filling a room', () => {
  const sizes = [
    { width: 4, length: 5, height: 2.4 },
    { width: 3.2, length: 3.6, height: 2.4 },
    { width: 6, length: 4, height: 2.7 },
    { width: 2.6, length: 5.5, height: 2.3 },
  ]
  for (const roomType of ['living_room', 'bedroom', 'dining_room', 'hallway'])
    test(`${roomType}: every piece is inside, off the doors and the windows, and off the others`, () => {
      for (const size of sizes)
        for (const fittings of [[], [door('n', 0.4)], [door('e', 0.3), glass('s', 0.6, 1.4)]]) {
          const set = room(size, fittings)
          const made = designRoom({ ...set, assets: CATALOGUE, roomType, priceOf })
          const doors = collectDoorKeepouts(Object.values(set.nodes)).map((one) => one.aabb)
          const standing = made.items.filter(
            (one) => !one.node.asset.attachTo && one.type !== 'rug',
          )
          for (const { node } of made.items.filter((one) => !one.node.asset.attachTo)) {
            const box = boxOf(node)
            expect(box.minX).toBeGreaterThanOrEqual(-size.width / 2 - 1e-6)
            expect(box.maxX).toBeLessThanOrEqual(size.width / 2 + 1e-6)
            expect(box.minZ).toBeGreaterThanOrEqual(-size.length / 2 - 1e-6)
            expect(box.maxZ).toBeLessThanOrEqual(size.length / 2 + 1e-6)
          }
          for (const [i, { node, type }] of standing.entries()) {
            expect(doors.some((one) => aabbsOverlap(boxOf(node), one))).toBe(false)
            for (const other of standing.slice(i + 1)) {
              if (type === 'dining_table' && other.type === 'dining_chair') continue
              expect([type, other.type, aabbsOverlap(boxOf(node), boxOf(other.node))]).toEqual([
                type,
                other.type,
                false,
              ])
            }
          }
        }
    })

  test('a living room is a sofa on a wall, a table in front of it and a TV facing it', () => {
    const made = designRoom({
      ...room({ width: 4, length: 5, height: 2.4 }),
      assets: CATALOGUE,
      roomType: 'living_room',
      priceOf,
    })
    expect(types(made)).toEqual(
      expect.arrayContaining(['sofa', 'coffee_table', 'tv_unit', 'armchair', 'rug']),
    )
    const at = (type: string) => made.items.find((one) => one.type === type)!.node
    const [sofa, table, tv] = [at('sofa'), at('coffee_table'), at('tv_unit')]
    const ahead = [Math.sin(sofa.rotation[1]), Math.cos(sofa.rotation[1])] as const
    const towards = (node: ItemNode) =>
      (node.position[0] - sofa.position[0]) * ahead[0] +
      (node.position[2] - sofa.position[2]) * ahead[1]
    expect(towards(table)).toBeGreaterThan(0.8)
    expect(towards(tv)).toBeGreaterThan(towards(table))
    // The TV looks back at the sofa.
    expect(Math.cos(tv.rotation[1] - sofa.rotation[1])).toBeCloseTo(-1)
  })

  test('chairs face the table, and bedside tables stand either side of the bed', () => {
    const set = room({ width: 5, length: 5, height: 2.4 })
    const dining = designRoom({ ...set, assets: CATALOGUE, roomType: 'dining_room', priceOf })
    const table = dining.items.find((one) => one.type === 'dining_table')!.node
    const chairs = dining.items.filter((one) => one.type === 'dining_chair')
    expect(chairs).toHaveLength(6)
    for (const { node } of chairs) {
      const to = [
        table.position[0] - node.position[0],
        table.position[2] - node.position[2],
      ] as const
      expect(
        Math.sin(node.rotation[1]) * to[0] + Math.cos(node.rotation[1]) * to[1],
      ).toBeGreaterThan(0)
    }
    const bedroom = designRoom({ ...set, assets: CATALOGUE, roomType: 'bedroom', priceOf })
    expect(types(bedroom).filter((type) => type === 'bedside_table')).toHaveLength(2)
  })

  test('uses only approved products, and says what is missing', () => {
    const set = room({ width: 4, length: 5, height: 2.4 })
    const waiting = CATALOGUE.map((asset) =>
      asset.id === 'coffee'
        ? product('coffee', 'coffee_table', [1, 0.4, 0.6], { fillable: false })
        : asset,
    )
    expect(fillable([{ id: 'x' }, { design: null }, { design: { readiness: {} } }])).toEqual([])
    const made = designRoom({ ...set, assets: waiting, roomType: 'living_room', priceOf })
    expect(types(made)).not.toContain('coffee_table')
    expect(made.skipped).toContainEqual({
      what: 'coffee table',
      reason: 'nothing approved in the catalogue yet',
    })
    expect(designRoom({ ...set, assets: [], roomType: 'living_room', priceOf }).items).toEqual([])
  })

  test('adds to what is there and does not bring a second sofa', () => {
    const set = room({ width: 4, length: 5, height: 2.4 })
    const first = designRoom({ ...set, assets: CATALOGUE, roomType: 'living_room', priceOf })
    const nodes = { ...set.nodes }
    for (const { node } of first.items) nodes[node.id] = node
    expect(
      designRoom({ ...set, nodes, assets: CATALOGUE, roomType: 'living_room', priceOf }).items,
    ).toEqual([])
  })

  test('hangs a mirror clear of the window and on the room side of the wall', () => {
    const set = room({ width: 3, length: 4, height: 2.4 }, [glass('n', 0.8, 1.4), door('s', 1)])
    const made = designRoom({ ...set, assets: CATALOGUE, roomType: 'hallway', priceOf })
    const mirror = made.items.find((one) => one.type === 'mirror')!.node
    expect(mirror.wallId).toBe(mirror.parentId as never)
    expect(mirror.position[1]).toBeGreaterThan(0.9)
  })
})

describe('designing a room in a style, to a budget', () => {
  const paint = (
    id: string,
    colour: string,
    productType = 'paint',
    surfaces = ['wall', 'ceiling'],
  ) =>
    ({
      id,
      label: id,
      category: 'colors',
      surfaces,
      previewColor: colour,
      preset: { maps: {} },
      design: (product(id, productType, [1, 1, 1]) as unknown as { design: object }).design,
    }) as unknown as MaterialCatalogItem
  const materials = [
    paint('white', '#F7F3EC'),
    paint('stone', '#E4DDD0'),
    paint('navy', '#1B2540'),
    paint('oak', '#A98050', 'floor_finish', ['floor']),
  ]
  const set = room({ width: 4, length: 5, height: 2.4 })
  const design = (more: object = {}) =>
    designRoom({
      ...set,
      assets: CATALOGUE,
      materials,
      roomType: 'living_room',
      style: WARM,
      priceOf,
      finishPence: (surface) => ({ wall: 70000, floor: 90000, ceiling: 32000 })[surface],
      ...more,
    })

  test('picks what the style prefers and its palette for the surfaces', () => {
    const made = design()
    expect(made.items.find((one) => one.type === 'sofa')!.name).toBe('sofa-dear')
    expect(made.finishes.map((one) => [one.surface, one.material.id])).toEqual([
      ['wall', 'stone'],
      ['floor', 'oak'],
      ['ceiling', 'white'],
    ])
    expect(made.pence).toBe(
      made.items.reduce((sum, one) => sum + one.pence!, 0) +
        made.finishes.reduce((sum, one) => sum + one.pence, 0),
    )
  })

  test('never goes over the budget, and keeps what the room needs before what is nice to have', () => {
    for (const budgetPence of [0, 50000, 120000, 200000, 300000, 450000, 900000]) {
      const made = design({ budgetPence })
      expect(made.pence).toBeLessThanOrEqual(budgetPence)
      if (budgetPence >= 120000)
        expect(types(made)).toEqual(expect.arrayContaining(['sofa', 'coffee_table']))
    }
    expect(design({ budgetPence: 50000 }).skipped).toContainEqual({
      what: 'sofa',
      reason: 'over the budget',
    })
  })

  test('a product without a price is never used against a budget, and is counted when there is none', () => {
    const assets = [
      product('asked', 'sofa', [2, 0.8, 0.9]),
      ...CATALOGUE.filter((one) => !one.id.startsWith('sofa')),
    ]
    expect(design({ assets, budgetPence: 900000 }).skipped).toContainEqual({
      what: 'sofa',
      reason: 'none of them has a price yet',
    })
    expect(design({ assets }).unpriced).toBe(1)
  })

  test('only uses products tagged with the style, and another try starts from another product', () => {
    const other = design({ style: { ...WARM, code: 'deco', name: 'Deco' } })
    expect(other.items).toEqual([])
    expect(other.skipped[0]).toEqual({ what: 'sofa', reason: 'nothing approved in Deco yet' })
    expect(design({ variant: 1 }).items[0]!.name).not.toBe(design().items[0]!.name)
  })
})
