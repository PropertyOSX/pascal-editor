import { describe, expect, test } from 'bun:test'
import { resetRoomGraph, STARTER_FLOOR } from './room-reset'

const room = () => ({
  rootNodeIds: ['site_1'],
  nodes: {
    site_1: { id: 'site_1', type: 'site', children: ['level_1'] },
    level_1: {
      id: 'level_1',
      type: 'level',
      children: ['wall_1', 'door_1', 'slab_1', 'ceiling_1', 'zone_1', 'item_1', 'feature_1'],
    },
    wall_1: {
      id: 'wall_1',
      type: 'wall',
      parentId: 'level_1',
      thickness: 0.1,
      slots: { a: 'library:paint' },
      faceRegions: [{ face: 'a' }],
      material: { color: '#fff' },
      children: ['window_1', 'item_2'],
    },
    window_1: { id: 'window_1', type: 'window', parentId: 'wall_1' },
    door_1: { id: 'door_1', type: 'door', parentId: 'level_1' },
    item_1: { id: 'item_1', type: 'item', parentId: 'level_1', children: ['item_3'] },
    feature_1: { id: 'feature_1', type: 'procedural-item', parentId: 'level_1' },
    item_2: { id: 'item_2', type: 'item', parentId: 'wall_1' },
    item_3: { id: 'item_3', type: 'item', parentId: 'item_1' },
    slab_1: { id: 'slab_1', type: 'slab', slots: { surface: 'library:oak' }, elevation: 0.05 },
    ceiling_1: { id: 'ceiling_1', type: 'ceiling', regions: [{}], height: 2.5 },
    zone_1: {
      id: 'zone_1',
      type: 'zone',
      floor: { finish: 'oak', regions: [{}], thickness: 0.1 },
      ceiling: { regions: [{}] },
    },
  },
})

describe('resetRoomGraph', () => {
  const result = resetRoomGraph(room())

  test('removes items, with anything inside them, and drops them from their parents', () => {
    expect(Object.keys(result.nodes).filter((id) => /^(item|feature)_/.test(id))).toEqual([])
    expect(result.nodes.level_1?.children).toEqual([
      'wall_1',
      'door_1',
      'slab_1',
      'ceiling_1',
      'zone_1',
    ])
    expect(result.nodes.wall_1?.children).toEqual(['window_1'])
  })

  test('keeps walls, doors, windows and their dimensions', () => {
    for (const id of ['wall_1', 'window_1', 'door_1', 'slab_1', 'ceiling_1', 'zone_1'])
      expect(result.nodes[id]).toBeDefined()
    expect(result.nodes.wall_1?.thickness).toBe(0.1)
    expect(result.nodes.slab_1?.elevation).toBe(0.05)
    expect(result.nodes.ceiling_1?.height).toBe(2.5)
    expect(result.nodes.zone_1?.floor).toEqual({ thickness: 0.1 })
  })

  test('clears paint and finishes on walls, floor and ceiling', () => {
    expect(result.nodes.wall_1).not.toHaveProperty('slots')
    expect(result.nodes.wall_1).not.toHaveProperty('faceRegions')
    expect(result.nodes.wall_1).not.toHaveProperty('material')
    expect(result.nodes.slab_1).not.toHaveProperty('regions')
    expect(result.nodes.slab_1).not.toHaveProperty('material')
    expect(result.nodes.slab_1?.slots).toEqual({ surface: STARTER_FLOOR })
    expect(result.nodes.ceiling_1).not.toHaveProperty('regions')
    expect(result.nodes.zone_1?.ceiling).toEqual({})
  })

  test('does not change the graph it was given', () => {
    const original = room()
    resetRoomGraph(original)
    expect(original).toEqual(room())
  })
})
