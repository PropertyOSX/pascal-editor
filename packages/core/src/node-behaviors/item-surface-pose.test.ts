import { describe, expect, test } from 'bun:test'
import { resolveNodeSurfacePose } from '../intent/surfaces'
import { CeilingNode } from '../schema/nodes/ceiling'
import { ItemNode } from '../schema/nodes/item'

const ceiling = CeilingNode.parse({
  id: 'ceiling_one',
  polygon: [
    [-2, -2],
    [2, -2],
    [2, 2],
    [-2, 2],
  ],
})
const pose = (asset: object, turn = 0) => {
  const item = ItemNode.parse({
    parentId: ceiling.id,
    asset: {
      id: 'light',
      category: 'lighting',
      name: 'Light',
      thumbnail: '',
      src: '/light.glb',
      dimensions: [0.4, 0.3, 0.4],
      attachTo: 'ceiling',
      ...asset,
    },
  })
  const binding = {
    target: ceiling.id,
    feature: 'underside',
    u: 0.5,
    v: -0.25,
    offset: 0,
    pose: 'normal' as const,
  }
  return resolveNodeSurfacePose(item, binding, ceiling.id, { [ceiling.id]: ceiling }, turn) as {
    position: [number, number, number]
    rotation: [number, number, number]
  }
}

describe('items under a ceiling', () => {
  test('a pendant hangs the right way up, its full height below the ceiling', () => {
    const flat = pose({ dimensions: [0.4, 0.1, 0.4] })
    const hung = pose({})
    expect(hung.rotation[0]).toBe(0)
    expect(hung.rotation[2]).toBe(0)
    expect(hung.position[0]).toBeCloseTo(0.5)
    expect(hung.position[1]).toBeCloseTo(flat.position[1] - 0.3)
    expect(Math.abs(pose({}, 0.5).rotation[1] - hung.rotation[1])).toBeCloseTo(0.5)
  })
  test('a shallow fixture stands on its fixing unless it says it is drawn as it hangs', () => {
    expect(Math.abs(pose({ dimensions: [0.4, 0.1, 0.4] }).rotation[0])).toBeCloseTo(Math.PI)
    expect(pose({ dimensions: [0.4, 0.1, 0.4], hangs: true }).rotation[0]).toBe(0)
  })
})
