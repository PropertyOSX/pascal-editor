import { describe, expect, test } from 'bun:test'
import { CUSTOMER_ROOM_LOCK } from './room-lock'

const node = (type: string) => ({ type }) as never

describe('the customer room lock', () => {
  test("holds the walls' shape and the storey height", () => {
    expect(CUSTOMER_ROOM_LOCK.lockedFields?.(node('wall'))).toEqual([
      'start',
      'end',
      'curveOffset',
      'height',
    ])
    expect(CUSTOMER_ROOM_LOCK.lockedFields?.(node('level'))).toEqual(['height'])
  })

  test('holds a floor item where the sliders put it, but not one hung on a wall or ceiling', () => {
    const floor = { type: 'item', asset: {} } as never
    const wall = { type: 'item', asset: { attachTo: 'wall' } } as never
    const ceiling = { type: 'item', asset: { attachTo: 'ceiling' } } as never
    expect(CUSTOMER_ROOM_LOCK.lockedFields?.(floor)).toEqual([
      'position',
      'rotation',
      'surfaceBinding',
      'surfaceRotation',
    ])
    expect(CUSTOMER_ROOM_LOCK.lockedFields?.(wall)).toEqual([])
    expect(CUSTOMER_ROOM_LOCK.lockedFields?.(ceiling)).toEqual([])
  })

  test('leaves paint, doors, windows and the room surfaces free', () => {
    for (const type of ['door', 'window', 'zone', 'slab', 'ceiling'])
      expect(CUSTOMER_ROOM_LOCK.lockedFields?.(node(type))).toEqual([])
  })

  test('walls and levels cannot be added or deleted; everything else can', () => {
    for (const type of ['wall', 'level']) {
      expect(CUSTOMER_ROOM_LOCK.canCreate?.(node(type))).toBe(false)
      expect(CUSTOMER_ROOM_LOCK.canDelete?.(node(type))).toBe(false)
    }
    for (const type of ['item', 'door', 'window']) {
      expect(CUSTOMER_ROOM_LOCK.canCreate?.(node(type))).toBe(true)
      expect(CUSTOMER_ROOM_LOCK.canDelete?.(node(type))).toBe(true)
    }
  })
})
