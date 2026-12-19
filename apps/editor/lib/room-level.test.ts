import { describe, expect, test } from 'bun:test'
import { roomLevelId } from './room-level'

const wall = (id: string) => [id, { id, type: 'wall' }] as const
const level = (id: string, n: number, children: string[] = []) =>
  [id, { id, type: 'level', level: n, children }] as const

describe('the level a customer room lives on', () => {
  test('is the one holding the walls, even when an empty basement was added', () => {
    const nodes = Object.fromEntries([
      level('basement', -1),
      level('ground', 0, ['w1', 'w2']),
      wall('w1'),
      wall('w2'),
    ])
    expect(roomLevelId(nodes)).toBe('ground')
  })

  test('with walls on two levels takes the one nearest the ground', () => {
    const nodes = Object.fromEntries([
      level('up', 1, ['a']),
      level('ground', 0, ['b']),
      wall('a'),
      wall('b'),
    ])
    expect(roomLevelId(nodes)).toBe('ground')
  })

  test('falls back to the level nearest the ground when there are no walls, and to nothing without levels', () => {
    expect(roomLevelId(Object.fromEntries([level('b', -1), level('g', 0)]))).toBe('g')
    expect(roomLevelId({})).toBeUndefined()
  })
})
