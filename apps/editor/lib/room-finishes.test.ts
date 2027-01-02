import { expect, test } from 'bun:test'
import type { AnyNode } from '@pascal-app/core'
import { roomWalls } from './artwork-on-wall'
import { basketLines } from './basket'
import { cataloguePrices } from './catalogue-prices'
import { readFeature } from './feature'
import { fitFeature } from './feature-fit'
import { TV_WALL } from './fixtures/features'
import { apiGraphSchema } from './graph-schema'
import { roomCart } from './property-cart'
import { blankRoom } from './property-scenes'
import { finishFittingPence, finishWrites } from './room-finishes'
import { CUSTOMER_ROOM_LOCK } from './room-lock'

const rates = { walls: 1800, ceiling: 1600, floor: 4500 }
const info = { number: 1, width: 4, length: 5, height: 2.4 }
const graph = blankRoom(info)
const nodes = graph.nodes as unknown as Record<string, AnyNode>
const feature = readFeature(TV_WALL, 'https://cocoon.example.com')!

test('a finish goes on the room side of every wall, and is charged as the basket charges it', () => {
  const writes = finishWrites(nodes, info, [{ surface: 'wall', material: { id: 'sage' } }])
  expect(writes).toHaveLength(4)
  expect(finishFittingPence(nodes, info, 'floor', rates)).toBe(20 * 4500)
  const painted = { ...nodes }
  for (const { id, data } of writes) painted[id] = { ...painted[id], ...data } as AnyNode
  const cart = roomCart({ id: 'r', name: 'R' }, painted as never, info, cataloguePrices(), rates)
  expect(cart.services.map((one) => one.id)).toEqual(['walls'])
  expect(finishFittingPence(nodes, info, 'wall', rates)).toBe(cart.servicesTotal)
  expect(finishFittingPence(painted, info, 'wall', rates)).toBe(0)
  // With no rate there is no price, rather than a free wall.
  expect(finishFittingPence(nodes, info, 'wall')).toBeNull()
  expect(finishFittingPence(painted, info, 'wall')).toBe(0)
})

test('a placed feature saves with the room, is priced from the live list, and cannot be stretched by hand', () => {
  const fit = fitFeature({ feature, wall: roomWalls(nodes, info)[0]!, room: info, nodes })
  if (!fit.ok) throw new Error(fit.reason)
  const saved = JSON.parse(JSON.stringify(fit.node))
  expect(
    apiGraphSchema.safeParse({ ...graph, nodes: { ...nodes, [saved.id]: saved } }).success,
  ).toBe(true)
  const price = (features = [feature]) =>
    basketLines({ d: saved }, cataloguePrices({ assets: [], materials: [], features }))[0]!.pence
  expect(price()).toBeGreaterThan(0)
  expect(price([])).toBeNull()
  expect(price([{ ...feature, version: 2 }])).toBeNull()
  expect(CUSTOMER_ROOM_LOCK.lockedFields(saved)).toEqual(
    expect.arrayContaining(['parameters', 'position', 'recipe', 'slots']),
  )
})

test('a product is priced only when its price is for one and says whether VAT is in it', () => {
  const asset = (id: string, more: object) => ({
    id,
    salePence: 10000,
    unit: 'each',
    packQuantity: 1,
    ...more,
  })
  const { item } = cataloguePrices({
    assets: [
      asset('in', { vatIncluded: true }),
      asset('plus', { vatIncluded: false }),
      asset('unknown', { vatIncluded: null }),
      asset('none', { vatIncluded: true, salePence: null }),
    ] as never,
    materials: [],
    features: [],
  })
  expect(['in', 'plus', 'unknown', 'none'].map(item)).toEqual([10000, 12000, null, null])
})
