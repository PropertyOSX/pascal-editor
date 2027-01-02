import { describe, expect, test } from 'bun:test'
import type { AnyNode, AssetInput, ItemNode, MaterialCatalogItem } from '@pascal-app/core'
import { aabbsOverlap, collectDoorKeepouts, itemPlanAabb } from '@pascal-app/core/agent-operations'
import { designRoom, fillable } from './auto-room'
import { cataloguePrices } from './catalogue-prices'
import type { StudioStyle } from './feature'
import { readFeature } from './feature'
import { planBoxOf } from './feature-fit'
import { TV_WALL, WARDROBE } from './fixtures/features'
import { type NewRoom, newRoom, type RoomInfo } from './property-rooms'
import { blankRoom } from './property-scenes'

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
    roomFacts: {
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
    expect(fillable([{ id: 'x' }, { roomFacts: null }, { roomFacts: { readiness: {} } }])).toEqual(
      [],
    )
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
      roomFacts: (product(id, productType, [1, 1, 1]) as unknown as { roomFacts: object })
        .roomFacts,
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

describe('a fitted feature in the room', () => {
  const tv = readFeature(TV_WALL, 'https://cocoon.example.com')!
  const wardrobe = readFeature(
    { ...WARDROBE, styles: ['warm'], roomTypes: ['bedroom'] },
    'https://cocoon.example.com',
  )!
  const features = [{ ...tv, styles: ['warm'] }, wardrobe]
  const { feature: featurePence } = cataloguePrices({ assets: [], materials: [], features })
  const plan = (
    size: { width: number; length: number; height: number },
    more: object = {},
    fittings: unknown[] = [],
  ) => {
    const set = room(size, fittings)
    return {
      ...set,
      made: designRoom({
        ...set,
        assets: CATALOGUE,
        features,
        roomType: 'living_room',
        style: WARM,
        priceOf,
        featurePence,
        ...more,
      }),
    }
  }
  const SIZE = { width: 4, length: 5, height: 2.4 }

  test('a TV wall goes up first, the sofa faces it, and there is no TV unit as well', () => {
    for (const fittings of [[], [door('n', 0.4)], [door('e', 0.3), glass('s', 0.6, 1.4)]]) {
      const { made, nodes } = plan(SIZE, {}, fittings)
      expect(made.feature?.feature.name).toBe('Slatted TV wall')
      expect(types(made)).toEqual(expect.arrayContaining(['sofa', 'coffee_table']))
      expect(types(made)).not.toContain('tv_unit')
      const box = planBoxOf(made.feature!.node as AnyNode, nodes)!
      const sofa = made.items.find((one) => one.type === 'sofa')!.node
      const to = [
        (box.minX + box.maxX) / 2 - sofa.position[0],
        (box.minZ + box.maxZ) / 2 - sofa.position[2],
      ] as const
      const ahead = Math.sin(sofa.rotation[1]) * to[0] + Math.cos(sofa.rotation[1]) * to[1]
      expect(ahead / Math.hypot(...to)).toBeGreaterThan(0.8)
      for (const { node } of made.items)
        if (!node.asset.attachTo) expect(aabbsOverlap(boxOf(node), box)).toBe(false)
    }
  })

  test('its price is in the total, and the budget still holds', () => {
    const { made } = plan(SIZE)
    expect(made.feature!.pence).toBeGreaterThan(0)
    expect(made.pence).toBe(
      made.feature!.pence! + made.items.reduce((sum, one) => sum + one.pence!, 0),
    )
    for (const budgetPence of [50000, 120000, 200000, 250000, 300000, 600000])
      expect(plan(SIZE, { budgetPence }).made.pence).toBeLessThanOrEqual(budgetPence)
    // Enough for the furniture and not for both: the sofa stays and the feature goes.
    const tight = plan(SIZE, { budgetPence: 150000 }).made
    expect(types(tight)).toEqual(expect.arrayContaining(['sofa', 'coffee_table']))
    expect(tight.feature).toBeNull()
    expect(tight.skipped).toContainEqual({ what: 'fitted feature', reason: 'over the budget' })
    expect(plan(SIZE, { budgetPence: 600000 }).made.feature).not.toBeNull()
  })

  test('one without a price is left out of a budget, and shown on request when there is none', () => {
    const unpriced = { featurePence: () => null }
    expect(plan(SIZE, unpriced).made).toMatchObject({ unpriced: 1, feature: { pence: null } })
    const made = plan(SIZE, { ...unpriced, budgetPence: 900000 }).made
    expect(made.feature).toBeNull()
    expect(made.skipped).toContainEqual({ what: 'fitted feature', reason: 'it has no price yet' })
  })

  test('only a feature tagged with the style and the room is used', () => {
    const other = plan(SIZE, { features: [tv, wardrobe] }).made
    expect(other.feature).toBeNull()
    expect(other.skipped).toContainEqual({
      what: 'fitted feature',
      reason: 'nothing approved in Warm yet',
    })
    expect(plan(SIZE, { style: null }).made.feature).toBeNull()
    expect(plan(SIZE, { features: null }).made.feature).toBeNull()
  })

  test('a bedroom gets a fitted wardrobe in place of a free-standing one, with the bed still in', () => {
    const style = {
      ...WARM,
      rooms: [
        {
          roomType: 'bedroom',
          requirements: [
            { productType: 'bed', surface: 'object', min: 1, max: 1 },
            { productType: 'bedside_table', surface: 'object', min: 1, max: 2 },
            { productType: 'wardrobe', surface: 'object', min: 0, max: 1 },
          ],
        },
      ],
    }
    const { made } = plan(SIZE, { roomType: 'bedroom', style }, [door('n', 0.4)])
    expect(made.feature?.feature.name).toBe('Fitted wardrobe')
    expect(types(made)).toEqual(expect.arrayContaining(['bed', 'bedside_table']))
    expect(types(made)).not.toContain('wardrobe')
    // Too small for both: the bed wins.
    const small = plan(
      { width: 2.4, length: 2.8, height: 2.4 },
      { roomType: 'bedroom', style },
    ).made
    expect(types(small)).toContain('bed')
  })

  test('a room that has a feature is not given another', () => {
    const { made, nodes, room: size } = plan(SIZE)
    const filled = { ...nodes, [made.feature!.node.id]: made.feature!.node as AnyNode }
    for (const { node } of made.items) filled[node.id] = node
    const again = designRoom({
      room: size,
      nodes: filled,
      assets: CATALOGUE,
      features,
      roomType: 'living_room',
      style: WARM,
      priceOf,
      featurePence,
    })
    expect(again.feature).toBeNull()
  })
})

describe('where things go', () => {
  const lamp = product('lamp', 'table_lamp', [0.25, 0.45, 0.25], {
    pence: 5000,
    placement: 'on_furniture',
  })
  const spot = {
    ...product('spot', 'ceiling_light', [0.2, 0.3, 0.1], {
      pence: 4000,
      placement: 'ceiling',
      attachTo: 'ceiling',
    }),
    places: ['ceiling', 'wall'],
  } as AssetInput
  const design = (roomType: string, more: AssetInput[], style: unknown = null) => {
    const { room: info, nodes } = room({ width: 4, length: 4.5, height: 2.4 } as never)
    return designRoom({
      room: info,
      nodes,
      assets: [...CATALOGUE, ...more],
      roomType,
      style: style as StudioStyle | null,
      priceOf,
    })
  }
  test('a lamp stands on a bedside table, one to a table, and comes after it', () => {
    const made = design('bedroom', [lamp])
    const lamps = made.items.filter((one) => one.type === 'table_lamp')
    const tables = made.items.filter((one) => one.type === 'bedside_table')
    expect(lamps.length).toBe(Math.min(2, tables.length))
    expect(new Set(lamps.map((one) => one.node.parentId)).size).toBe(lamps.length)
    for (const one of lamps) {
      const table = tables.find((other) => other.node.id === one.node.parentId)!
      expect(one.node.position).toEqual([0, 0.55, 0])
      expect(made.items.indexOf(table)).toBeLessThan(made.items.indexOf(one))
      expect(table.node.asset.surface?.height).toBe(0.55)
    }
  })
  test('a light goes on the ceiling first, and on a wall when the ceiling is taken', () => {
    const style = {
      id: 's',
      code: 'warm',
      name: 'Warm',
      palette: ['#ffffff'],
      preferredMaterials: [],
      rooms: [
        {
          roomType: 'hallway',
          requirements: [{ productType: 'ceiling_light', surface: 'object', min: 2, max: 2 }],
        },
      ],
    }
    const { items } = design('hallway', [spot], style)
    expect(items.map((one) => one.node.asset.attachTo)).toEqual(['ceiling', 'wall-side'])
    expect(items.every((one) => one.node.asset.id === 'spot')).toBe(true)
  })
  test('nothing is said about small touches the catalogue does not have', () => {
    expect(design('bedroom', []).skipped.some((one) => /lamp/.test(one.what))).toBe(false)
  })
})

describe('kitchens', () => {
  const pieces = [
    product('run', 'kitchen_run', [4.2, 2.2, 0.63], {
      clearanceMm: { front: 900, back: null, left: null, right: null },
    }),
    product('small-run', 'kitchen_run', [2.7, 2.2, 0.63], { roomTypes: ['kitchen'] }),
    product('tall', 'kitchen_tall', [1.2, 2.2, 0.63], {}),
    product('island', 'kitchen_island', [2.4, 0.9, 1], { placement: 'free_standing' }),
    product('stool', 'bar_stool', [0.42, 0.88, 0.42], { placement: 'free_standing' }),
  ]
  const need = (productType: string, min: number, max = min) => ({
    productType,
    surface: 'object',
    min,
    max,
  })
  const style = {
    id: 's',
    code: 'warm',
    name: 'Warm',
    palette: ['#ffffff'],
    preferredMaterials: [],
    rooms: [
      { roomType: 'kitchen', requirements: [need('kitchen_run', 1), need('kitchen_tall', 1)] },
      {
        roomType: 'open_plan',
        requirements: [
          need('kitchen_run', 1),
          need('kitchen_island', 1),
          need('bar_stool', 3),
          need('dining_table', 1),
          need('dining_chair', 4),
          need('sofa', 1),
          need('tv_unit', 1),
        ],
      },
    ],
  } as unknown as StudioStyle
  const design = (roomType: string, width: number, length: number) => {
    const { room: info, nodes } = room({ width, length, height: 2.4 })
    return designRoom({
      room: info,
      nodes,
      assets: [...CATALOGUE, ...pieces],
      roomType,
      style,
      priceOf,
    })
  }
  test('open plan: kitchen at one end, stools at the island, sofa and TV at the other', () => {
    for (const [width, length] of [[6, 9], [7.5, 7]] as const) {
      const { items, skipped } = design('open_plan', width, length)
      expect(skipped).toEqual([])
      const at = (type: string) => items.find((one) => one.type === type)!.node
      const far = (a: ItemNode, b: ItemNode) =>
        Math.hypot(a.position[0] - b.position[0], a.position[2] - b.position[2])
      const [run, island, sofa] = [at('kitchen_run'), at('kitchen_island'), at('sofa')]
      // The island is square to the run with at least 900 mm between them.
      expect(far(run, island)).toBeGreaterThanOrEqual(0.315 + 0.9 + 0.5 - 1e-6)
      expect(far(run, sofa)).toBeGreaterThan(far(run, island))
      expect(items.filter((one) => one.type === 'bar_stool')).toHaveLength(3)
    }
  })
  test('a separate kitchen has room for its tall units beside the run or across from it', () => {
    expect(design('kitchen', 3.2, 3.4).items.map((one) => one.type)).toEqual([
      'kitchen_run',
      'kitchen_tall',
    ])
  })
})
