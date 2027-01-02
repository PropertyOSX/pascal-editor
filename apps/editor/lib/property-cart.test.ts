import { describe, expect, test } from 'bun:test'
import { totalText } from './basket'
import { cataloguePrices } from './catalogue-prices'
import { propertyCart, roomCart } from './property-cart'

const size = { width: 4, length: 5, height: 2.5 }
const chair = {
  id: 'item_1',
  type: 'item',
  name: 'Lounge chair',
  asset: { id: 'mid-century-lounge-chair', dimensions: [1, 1.2, 1] as [number, number, number] },
}
const unknown = { id: 'item_2', type: 'item', name: 'Mystery', asset: { id: 'not-priced' } }
const prices = {
  ...cataloguePrices(),
  item: (id: string) => (id === chair.asset.id ? 89900 : null),
}
const rates = { walls: 1800, ceiling: 1600, floor: 4500 }
const paintedCeiling = { id: 'c1', type: 'ceiling', materialPreset: 'plaster' }

describe('a room cart', () => {
  test('holds the items and services of that room and their totals', () => {
    const cart = roomCart(
      { id: 'r1', name: 'Room 1' },
      { item_1: chair, item_2: unknown, c1: paintedCeiling },
      size,
      prices,
      rates,
    )
    expect(cart.items.map((line) => line.name)).toEqual(['Lounge chair', 'Mystery'])
    expect(cart.itemsTotal).toBe(89900)
    expect(cart.services).toHaveLength(1)
    expect(cart.servicesTotal).toBe(Math.round(20 * 1600))
    expect(cart.total).toBe(cart.itemsTotal + cart.servicesTotal)
  })

  test('until there are real prices and rates, nothing is charged and the basket says so', () => {
    const cart = roomCart({ id: 'r1', name: 'Room 1' }, { item_1: chair, c1: paintedCeiling }, size)
    expect([...cart.items, ...cart.services].map((line) => line.pence)).toEqual([null, null])
    expect(totalText([...cart.items, ...cart.services])).toBe('Price on request')
    expect(totalText([{ pence: 89900 }, { pence: null }])).toBe('£899.00 + 1 on request')
    expect(totalText([])).toBe('£0.00')
  })

  test('an empty room costs nothing', () => {
    const cart = roomCart({ id: 'r2', name: 'Room 2' }, {}, size)
    expect([cart.items, cart.services, cart.total]).toEqual([[], [], 0])
  })
})

describe('a property cart', () => {
  test('adds up every room, keeping them in order', () => {
    const one = roomCart({ id: 'r1', name: 'Room 1' }, { item_1: chair }, size, prices, rates)
    const two = roomCart({ id: 'r2', name: 'Room 2' }, { c1: paintedCeiling }, size, prices, rates)
    const cart = propertyCart([one, two])
    expect(cart.rooms.map((room) => room.name)).toEqual(['Room 1', 'Room 2'])
    expect(cart.itemCount).toBe(1)
    expect(cart.serviceCount).toBe(1)
    expect(cart.total).toBe(one.total + two.total)
  })

  test('a property with no rooms is empty', () => {
    expect(propertyCart([])).toEqual({ rooms: [], itemCount: 0, serviceCount: 0, total: 0 })
  })
})
