import { describe, expect, test } from 'bun:test'
import { propertySummaries, typedDelete } from './property-admin'

const id = (n: number) => `property-${String(n).repeat(36).slice(0, 36)}`
const scene = (n: number, createdAt: string, updatedAt = createdAt) => ({
  projectId: id(n),
  createdAt,
  updatedAt,
})

describe('propertySummaries', () => {
  const scenes = [
    scene(1, '2026-01-01', '2026-03-01'),
    scene(1, '2026-01-02', '2026-01-02'),
    scene(2, '2026-02-01', '2026-02-05'),
    { projectId: 'other', createdAt: '2026-01-01', updatedAt: '2026-01-01' },
    { projectId: null, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
  ]

  test('counts rooms, ignores anything that is not a property, newest edit first', () => {
    expect(propertySummaries(scenes, {})).toEqual([
      { id: id(1), name: 'Property 1', rooms: 2 },
      { id: id(2), name: 'Property 2', rooms: 1 },
    ])
  })

  test('default names follow creation order, not edit order; chosen names win', () => {
    const named = propertySummaries(scenes, { [id(2)]: 'Beach house' })
    expect(named.map((p) => p.name)).toEqual(['Property 1', 'Beach house'])
  })
})

describe('typedDelete', () => {
  test('needs the word DELETE, any case, nothing else', () => {
    expect(typedDelete.safeParse({ confirm: 'DELETE' }).success).toBe(true)
    expect(typedDelete.safeParse({ confirm: ' delete ' }).success).toBe(true)
    expect(typedDelete.safeParse({ confirm: 'yes' }).success).toBe(false)
    expect(typedDelete.safeParse({}).success).toBe(false)
  })
})

describe('customer gate for property admin', () => {
  const { customerPathAllowed } = require('./decoratus-customer-auth')
  const property = `/api/customer/properties/${id(1)}`
  test('allows adding a room, renaming and deleting a property, deleting a room, resetting a room', () => {
    expect(customerPathAllowed(`${property}/rooms`, 'POST')).toBe(true)
    expect(customerPathAllowed(`${property}/rooms`, 'GET')).toBe(false)
    expect(customerPathAllowed(property, 'PATCH')).toBe(true)
    expect(customerPathAllowed(property, 'DELETE')).toBe(true)
    expect(customerPathAllowed('/api/customer/rooms/room-1', 'DELETE')).toBe(true)
    expect(customerPathAllowed('/api/scenes/room-1/reset', 'POST')).toBe(true)
  })
  test('allows nothing else around them', () => {
    expect(customerPathAllowed(property, 'GET')).toBe(false)
    expect(customerPathAllowed('/api/customer/properties/not-a-property', 'DELETE')).toBe(false)
    expect(customerPathAllowed('/api/customer/rooms/room-1', 'PATCH')).toBe(false)
    expect(customerPathAllowed('/api/scenes/room-1/reset', 'GET')).toBe(false)
    expect(customerPathAllowed('/api/scenes/room-1', 'DELETE')).toBe(false)
  })
})
