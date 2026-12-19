import { expect, test } from 'bun:test'
import { propertyInput } from './property-rooms'

const room = { width: 4, length: 5, height: 2.6 }

test('every room carries its own height, and bad measurements are refused', () => {
  for (const n of [0, -2, Number.NaN, Number.POSITIVE_INFINITY]) {
    expect(propertyInput.safeParse({ rooms: [{ ...room, height: n }] }).success).toBe(false)
    expect(propertyInput.safeParse({ rooms: [{ ...room, width: n }] }).success).toBe(false)
  }
  expect(propertyInput.safeParse({ rooms: [] }).success).toBe(false)
  expect(propertyInput.safeParse({ rooms: [{ width: 3, length: 3 }] }).success).toBe(false)
  expect(
    propertyInput.parse({ rooms: [room, { ...room, height: 3.2 }] }).rooms.map((r) => r.height),
  ).toEqual([2.6, 3.2])
})

test('the property name is optional, trimmed, and cannot be blank', () => {
  expect(propertyInput.parse({ name: '  Beach house ', rooms: [room] }).name).toBe('Beach house')
  expect(propertyInput.parse({ rooms: [room] }).name).toBeUndefined()
  expect(propertyInput.safeParse({ name: '   ', rooms: [room] }).success).toBe(false)
  expect(propertyInput.safeParse({ name: 'x'.repeat(81), rooms: [room] }).success).toBe(false)
})

test('a property holds at most ten rooms', () => {
  const room = { width: 3, length: 4, height: 2.5 }
  expect(propertyInput.safeParse({ rooms: Array.from({ length: 10 }, () => room) }).success).toBe(
    true,
  )
  expect(propertyInput.safeParse({ rooms: Array.from({ length: 11 }, () => room) }).success).toBe(
    false,
  )
})
