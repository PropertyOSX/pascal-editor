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
      'topProfile',
    ])
    expect(CUSTOMER_ROOM_LOCK.lockedFields?.(node('level'))).toEqual(['height'])
  })

  test('holds a wall or ceiling item where the buttons put it, but lets floor furniture be dragged', () => {
    const floor = { type: 'item', asset: {} } as never
    const wall = { type: 'item', asset: { attachTo: 'wall' } } as never
    const ceiling = { type: 'item', asset: { attachTo: 'ceiling' } } as never
    expect(CUSTOMER_ROOM_LOCK.lockedFields?.(floor)).toEqual([])
    expect(CUSTOMER_ROOM_LOCK.lockedFields?.(wall)).toEqual([
      'position',
      'rotation',
      'wallId',
      'wallT',
      'side',
    ])
    expect(CUSTOMER_ROOM_LOCK.lockedFields?.(ceiling)).toContain('position')
  })

  test('lets a wall or ceiling item still being placed finish its placement', () => {
    const draft = { type: 'item', asset: { attachTo: 'wall' }, metadata: { isTransient: true } }
    expect(CUSTOMER_ROOM_LOCK.lockedFields?.(draft as never)).toEqual([])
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

  test('slopes and dormers keep their shape but take paint; the glass in them does not', () => {
    const part = (key: string) =>
      ({ type: 'block', id: key, metadata: { roomPart: key }, slots: {} }) as never
    expect(CUSTOMER_ROOM_LOCK.lockedFields?.(part('slope-n'))).toContain('topology')
    expect(CUSTOMER_ROOM_LOCK.lockedFields?.(part('slope-n'))).not.toContain('slots')
    expect(CUSTOMER_ROOM_LOCK.lockedFields?.(part('window-a'))).toContain('slots')
    expect(CUSTOMER_ROOM_LOCK.canDelete?.(part('slope-n'))).toBe(false)
  })
})
