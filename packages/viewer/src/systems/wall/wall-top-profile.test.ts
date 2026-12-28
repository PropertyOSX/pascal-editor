import { describe, expect, test } from 'bun:test'
import { WallNode } from '@pascal-app/core/schema'
import { generateExtrudedWall } from './wall-geometry'

const topAt = (topProfile: [number, number][] | undefined, from: number, to: number) => {
  const wall = WallNode.parse({
    start: [0, 0],
    end: [4, 0],
    height: 2.5,
    thickness: 0.1,
    topProfile,
  })
  const geometry = generateExtrudedWall(
    wall,
    [],
    { junctionData: new Map(), junctions: new Map() },
    2.5,
  )
  const position = geometry.getAttribute('position')
  if (!position) return null
  let top = Number.NEGATIVE_INFINITY
  for (let i = 0; i < position.count; i++)
    if (position.getX(i) >= from && position.getX(i) <= to) top = Math.max(top, position.getY(i))
  return top
}

describe('a wall trimmed to a roof', () => {
  const gable: [number, number][] = [
    [0, 1],
    [1.5, 2.5],
    [4, 2.5],
  ]

  test('stands at the height of its outline at each end', () => {
    expect(topAt(undefined, -1, 0.01)).toBeCloseTo(2.5)
    expect(topAt(gable, -1, 0.01)).toBeCloseTo(1, 1)
    expect(topAt(gable, 3.9, 5)).toBeCloseTo(2.5)
  })

  test('has no body when the outline is the floor', () => {
    expect(
      topAt(
        [
          [0, 0],
          [4, 0],
        ],
        -1,
        5,
      ),
    ).toBeNull()
  })
})
