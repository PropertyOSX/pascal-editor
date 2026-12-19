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

  test('leaves paint, doors, windows and furniture free', () => {
    for (const type of ['item', 'door', 'window', 'zone', 'slab', 'ceiling'])
      expect(CUSTOMER_ROOM_LOCK.lockedFields?.(node(type))).toEqual([])
  })

  test('walls cannot be added or deleted; everything else can', () => {
    expect(CUSTOMER_ROOM_LOCK.canCreate?.(node('wall'))).toBe(false)
    expect(CUSTOMER_ROOM_LOCK.canDelete?.(node('wall'))).toBe(false)
    for (const type of ['item', 'door', 'window']) {
      expect(CUSTOMER_ROOM_LOCK.canCreate?.(node(type))).toBe(true)
      expect(CUSTOMER_ROOM_LOCK.canDelete?.(node(type))).toBe(true)
    }
  })
})
