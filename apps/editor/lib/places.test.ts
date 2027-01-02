import { describe, expect, test } from 'bun:test'
import type { AssetInput } from '@pascal-app/core'
import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import { assetOn, finishRefusal, placeChoices } from './places'

const light = {
  id: 'propertyos-1',
  name: 'Spotlight',
  category: 'lighting',
  src: '/x.glb',
  thumbnail: '',
  dimensions: [0.2, 0.3, 0.1],
  attachTo: 'ceiling',
  offset: [0.01, 0.02, 0],
  rotation: [0, 0.4, 0],
  places: ['ceiling', 'wall'],
} as unknown as AssetInput
/** Where a point of the model file ends up, as the viewer draws it. */
const drawn = (asset: AssetInput, at: [number, number, number]) =>
  new Vector3(...at)
    .applyMatrix4(
      new Matrix4().compose(
        new Vector3(...(asset.offset as [number, number, number])),
        new Quaternion().setFromEuler(new Euler(...(asset.rotation as [number, number, number]))),
        new Vector3(1, 1, 1),
      ),
    )
    .toArray()
const near = (a: number[], b: number[]) => {
  for (const [i, one] of a.entries()) expect(one).toBeCloseTo(b[i]!, 6)
}

describe('a product in more than one place', () => {
  test('a ceiling light turns so that its fixing meets the wall, and comes out into the room', () => {
    const wall = assetOn(light, 'wall')
    expect(wall.attachTo).toBe('wall-side')
    expect(wall.id).toBe(light.id)
    expect(wall.dimensions).toEqual([0.2, 0.1, 0.3])
    const [, , back] = drawn({ ...wall }, [0, 0.28, 0])
    const [, , front] = drawn(wall, [0, -0.02, 0])
    expect(back).toBeCloseTo(0, 6)
    expect(front).toBeCloseTo(0.3, 6)
  })
  test('there and back again draws it as it was', () => {
    const again = assetOn(assetOn(light, 'wall'), 'ceiling')
    expect(again.dimensions).toEqual(light.dimensions)
    for (const at of [[0, 0, 0], [0.1, 0.2, 0.3]] as [number, number, number][])
      near(drawn(again, at), drawn(light, at))
  })
  test('a standing mirror goes back against a wall the same way up', () => {
    const mirror = { ...light, attachTo: undefined, offset: [0, 0, 0], rotation: [0, 0, 0] } as never
    const wall = assetOn(mirror as AssetInput, 'wall')
    expect(wall.dimensions).toEqual([0.2, 0.3, 0.1])
    near(drawn(wall, [0, 0.3, -0.05]), [0, 0.3, 0])
  })
  test('the choice is offered only when there is one', () => {
    expect(placeChoices(light).map((one) => [one.label, one.on])).toEqual([
      ['Wall', false],
      ['Ceiling', true],
    ])
    expect(placeChoices({ ...light, places: ['ceiling'] } as never)).toEqual([])
    expect(placeChoices({ ...light, places: undefined } as never)).toEqual([])
    expect(placeChoices({ ...light, attachTo: undefined, places: ['floor', 'table'] } as never)).toEqual([])
  })
})
test('a finish says where it goes when it is refused', () => {
  const paper = { label: 'Botanical', surfaces: ['wall'] }
  expect(finishRefusal(paper, 'floor')).toBe('Botanical is for walls, not floors.')
  expect(finishRefusal(paper, 'wall')).toBeNull()
  expect(finishRefusal({ label: 'Gold mosaic', surfaces: ['wall', 'floor'] }, 'floor')).toBeNull()
  expect(finishRefusal(undefined, 'floor')).toBeNull()
})
