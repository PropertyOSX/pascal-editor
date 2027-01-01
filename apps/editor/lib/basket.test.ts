import { describe, expect, test } from 'bun:test'
import { basketLines, basketTotal, formatPence, itemLabelPoint, serviceLines } from './basket'

const chair = {
  id: 'item_1',
  type: 'item',
  name: 'Lounge chair',
  position: [1, 0, 2] as [number, number, number],
  asset: { id: 'chair', dimensions: [1, 1.2, 1] as [number, number, number] },
}
const picture = {
  id: 'item_2',
  type: 'item',
  parentId: 'wall_1',
  position: [2, 1, 0] as [number, number, number],
  asset: {
    id: 'picture',
    name: 'Picture',
    dimensions: [0.8, 0.6, 0.05] as [number, number, number],
    attachTo: 'wall',
  },
}
const wall = {
  id: 'wall_1',
  type: 'wall',
  start: [0, 0] as [number, number],
  end: [0, 4] as [number, number],
}
const nodes = {
  wall_1: wall,
  item_1: chair,
  item_2: picture,
  level_1: { id: 'level_1', type: 'level' },
}
const pence: Record<string, number> = { chair: 89900 }
const prices = { item: (id: string) => pence[id] ?? null, design: () => 250000 }

import { STARTER_FLOOR } from './room-reset'

describe('the basket', () => {
  test('lists every item with its price, and none of the other nodes', () => {
    const lines = basketLines(nodes, prices)
    expect(lines).toEqual([
      {
        id: 'item_1',
        name: 'Lounge chair',
        pence: 89900,
        includes: 'Supply and fit, old one taken away if needed',
      },
      { id: 'item_2', name: 'Picture', pence: null, includes: 'Supply and delivery' },
    ])
  })

  test('lists a ready-made design with the size it was made to, and no other authored piece', () => {
    const made = {
      id: 'd',
      type: 'procedural-item',
      name: 'TV wall',
      parameters: { width: 3, height: 2.4 },
    }
    const wall = { ...made, metadata: { readyDesign: { id: 'x', version: 1 } } }
    expect(basketLines({ wall, other: { ...made, id: 'o' } }, prices)).toEqual([
      {
        id: 'd',
        name: 'TV wall',
        pence: 250000,
        includes: 'Made to fit 300 × 240 cm, supply and fit',
      },
    ])
  })

  test('totals only the items that have a price', () => {
    expect(
      basketTotal([
        { id: 'a', name: 'a', pence: 100 },
        { id: 'b', name: 'b', pence: null },
      ]),
    ).toBe(100)
    expect(basketTotal([])).toBe(0)
  })

  test('shows pounds', () => {
    expect(formatPence(89900)).toBe('£899.00')
    expect(formatPence(32550)).toBe('£325.50')
  })
})

describe('price label positions', () => {
  test('a floor item gets its label just above it', () => {
    expect(itemLabelPoint(nodes, chair, 2.5)).toEqual([1, 1.3, 2])
  })

  test('a wall item gets its label along its wall', () => {
    const point = itemLabelPoint(nodes, picture, 2.5)!
    expect(point[0]).toBeCloseTo(0)
    expect(point[1]).toBeCloseTo(1.7)
    expect(point[2]).toBeCloseTo(2)
  })

  test('a ceiling item gets its label near the top of the room', () => {
    const light = { ...chair, asset: { id: 'light', attachTo: 'ceiling' } }
    expect(itemLabelPoint(nodes, light, 2.5)).toEqual([1, 2.2, 2])
  })

  test('an item on a missing wall has no label', () => {
    expect(itemLabelPoint({}, picture, 2.5)).toBeNull()
  })
})

describe('services', () => {
  const room = { width: 4, length: 5, height: 2.5 }
  const rates = { walls: 1000, ceiling: 2000, floor: 3000 }
  const longWall = {
    id: 'w1',
    type: 'wall',
    start: [0, 0] as [number, number],
    end: [4, 0] as [number, number],
  }

  test('an unfinished room needs no fitting', () => {
    expect(serviceLines({ w1: longWall }, room, rates)).toEqual([])
  })

  test('a finished wall is charged by its area, using the room height when it has none', () => {
    const lines = serviceLines(
      { w1: { ...longWall, interiorMaterialPreset: 'studio-paint-matt-sage' } },
      room,
      rates,
    )
    expect(lines).toEqual([
      { id: 'walls', name: 'Supply and fit wall finish', area: 10, pence: 10000 },
    ])
  })

  test('paint is found where the paint brush leaves it', () => {
    const area = (extra: object) =>
      serviceLines({ w1: longWall, ...extra } as never, room, rates).map((line) => line.area)
    expect(area({ w1: { ...longWall, slots: { a: 'library:sage' } } })).toEqual([10])
    expect(area({ z: { id: 'z', type: 'zone', wallMaterial: 'library:sage' } })).toEqual([10])
    const one = [{ wallId: 'w1', face: 'a', finish: 'library:sage' }]
    expect(area({ z: { id: 'z', type: 'zone', wallOverrides: one } })).toEqual([10])
    expect(area({ z: { id: 'z', type: 'zone', wallOverrides: [] } })).toEqual([])
    const surface = (type: string, ref: string) => ({
      f: { id: 'f', type, slots: { surface: ref } },
    })
    expect(area(surface('ceiling', 'library:sage'))).toEqual([20])
    expect(area(surface('slab', 'library:oak'))).toEqual([20])
    expect(area(surface('slab', STARTER_FLOOR))).toEqual([])
  })

  test('a shaped room is charged for its real faces and floor', () => {
    const shape = {
      features: [{ id: 'f1', kind: 'chimney', wall: 'n', from: 1, width: 2, depth: 0.5 }],
    } as const
    const side = { ...longWall, metadata: { roomFace: 'n-f1-l' }, slots: { a: 'library:sage' } }
    const floor = { id: 'z1', type: 'zone', floor: { finish: 'oak' } }
    const lines = serviceLines({ w1: side, z1: floor } as never, { ...room, shape } as never, rates)
    expect(lines.map((line) => line.area)).toEqual([0.5 * 2.5, 19])
  })

  test('a finished ceiling and floor are charged by the floor area', () => {
    const lines = serviceLines(
      {
        c1: { id: 'c1', type: 'ceiling', materialPreset: 'plaster' },
        z1: { id: 'z1', type: 'zone', floor: { finish: 'oak' } },
      },
      room,
      rates,
    )
    expect(lines.map((line) => [line.id, line.pence])).toEqual([
      ['ceiling', 40000],
      ['floor', 60000],
    ])
  })

  test('services and items add up in one total', () => {
    expect(basketTotal([...basketLines(nodes, prices), { pence: 10000 }])).toBe(99900)
  })
})
