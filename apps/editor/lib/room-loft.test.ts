import { describe, expect, test } from 'bun:test'
import { serviceLines } from './basket'
import { fitFloorItem } from './customer-nav'
import { blankRoom } from './property-scenes'
import {
  ceilingAt,
  faceArea,
  faceNormal,
  flatCeilingArea,
  type LoftRoom,
  loftAreas,
  loftParts,
  loftProblem,
} from './room-loft'
import { partKeyOf } from './room-parts'
import { planRoomResize, type RoomDims } from './room-resize'
import { type RoomShape, roomOutline, shapeProblem } from './room-shape'

const room = (shape?: RoomShape): RoomDims & LoftRoom => ({
  width: 4,
  length: 5,
  height: 2.4,
  ...(shape ? { shape } : {}),
})
// 45 degrees: up from a 1 m wall to 2.4 m, 1.4 m into the room.
const dormerLoft = room({ slopes: [{ wall: 'n', low: 1, run: 1.4 }] })
const window = {
  id: 'a',
  kind: 'window',
  wall: 'n',
  from: 1,
  width: 0.8,
  height: 1,
  sill: 1.3,
} as const
const dormer = {
  id: 'b',
  kind: 'dormer',
  wall: 'n',
  from: 2.2,
  width: 1.4,
  height: 2.3,
  sill: 1,
} as const

describe('the ceiling over a loft', () => {
  test('slopes on one side and is flat to the other wall', () => {
    expect(ceilingAt(dormerLoft, [0, -2.5])).toBeCloseTo(1)
    expect(ceilingAt(dormerLoft, [0, -1.8])).toBeCloseTo(1.7)
    expect(ceilingAt(dormerLoft, [0, 0])).toBeCloseTo(2.4)
    expect(ceilingAt(dormerLoft, [0, 2.5])).toBeCloseTo(2.4)
  })

  test('walls are measured to the slope', () => {
    const [low, side, high] = roomOutline(dormerLoft).faces.map((face) =>
      faceArea(dormerLoft, face),
    )
    expect(low).toBeCloseTo(4)
    expect(side).toBeCloseTo(5 * 2.4 - (1.4 * 1.4) / 2)
    expect(high).toBeCloseTo(4 * 2.4)
  })

  test('the slope and the flat part add up', () => {
    expect(loftAreas(dormerLoft).get('slope-n:body')).toBeCloseTo(4 * 1.4 * Math.SQRT2)
    expect(flatCeilingArea(dormerLoft)).toBeCloseTo(4 * 3.6)
    const ridge = room({
      slopes: [
        { wall: 'e', low: 0, run: 2 },
        { wall: 'w', low: 0, run: 2 },
      ],
    })
    expect(loftProblem(ridge)).toBeNull()
    expect(flatCeilingArea(ridge)).toBeCloseTo(0)
  })

  test('a roof window and a dormer take their holes out of the slope', () => {
    const whole = loftAreas(dormerLoft).get('slope-n:body')!
    const opened = room({ ...dormerLoft.shape, openings: [window, dormer] })
    expect(loftProblem(opened)).toBeNull()
    const areas = loftAreas(opened)
    expect(areas.get('slope-n:body')).toBeCloseTo(whole - 0.8 - 1.4 * 1.3 * Math.SQRT2)
    expect(areas.get('dormer-b:ceiling')).toBeCloseTo(1.4 * 1.3)
  })

  test('every part faces the room', () => {
    for (const wall of ['n', 'e', 's', 'w'] as const) {
      const parts = loftParts(
        room({
          slopes: [{ wall, low: 0.4, run: 2 }],
          openings: [
            { ...window, wall },
            { ...dormer, wall, from: 2.2 },
          ],
        }),
      )
      const slope = parts.find((part) => part.key === `slope-${wall}`)!
      expect(slope.faces.every((face) => faceNormal(face.points)[1] < 0)).toBe(true)
      const pane = parts
        .find((part) => part.key === 'window-b')!
        .faces.find((face) => face.slot === 'pane')!
      const into = roomOutline(room()).faces.find((face) => face.key === wall)!.inward
      const normal = faceNormal(pane.points)
      expect(normal[0] * into[0] + normal[2] * into[1]).toBeGreaterThan(0)
    }
  })

  test('says what is wrong in plain words', () => {
    const wrong = (shape: RoomShape) => shapeProblem(room(shape)) ?? loftProblem(room(shape))
    expect(wrong({ slopes: [{ wall: 'n', low: 2.4, run: 1 }] })).toContain('lower than the ceiling')
    expect(wrong({ slopes: [{ wall: 'n', low: 1, run: 6 }] })).toContain('5 m deep')
    expect(wrong({ ...dormerLoft.shape, openings: [{ ...window, height: 2 }] })).toContain(
      'top of the slope',
    )
    expect(wrong({ ...dormerLoft.shape, openings: [{ ...window, from: 3.5 }] })).toContain(
      'does not fit',
    )
    expect(wrong({ ...dormerLoft.shape, openings: [window, { ...window, id: 'c' }] })).toContain(
      'same place',
    )
  })
})

describe('a loft in the scene', () => {
  test('bare slopes cost nothing', () => {
    const { nodes } = blankRoom({ ...dormerLoft, number: 1 })
    expect(serviceLines(nodes as never, dormerLoft, { walls: 1, ceiling: 1, floor: 1 })).toEqual([])
  })

  const graph = (dims: RoomDims) => blankRoom({ ...dims, number: 1 })

  test('has its slope, trimmed walls and a ceiling cut back to the flat part', () => {
    const { nodes } = graph(room({ ...dormerLoft.shape, openings: [window, dormer] }))
    const all = Object.values(nodes)
    expect(all.map(partKeyOf).filter(Boolean).sort()).toEqual([
      'cut-n',
      'dormer-b',
      'slope-n',
      'window-a',
      'window-b',
    ])
    const ceiling = all.find((node) => node.type === 'ceiling')!
    expect(ceiling.type === 'ceiling' && Math.min(...ceiling.polygon.map((p) => p[1]))).toBeCloseTo(
      -1.1,
    )
    const trimmed = all.filter((node) => node.type === 'wall' && node.topProfile)
    expect(trimmed).toHaveLength(3)
  })

  const plan = (from: RoomDims, to: RoomDims, paint?: string) => {
    const { nodes } = graph(from)
    const plain = Object.fromEntries(
      Object.values(nodes).map((node) => [node.id, node]),
    ) as never as Record<string, { id: string; type: string; slots?: object }>
    if (paint)
      for (const node of Object.values(plain))
        if (partKeyOf(node) === 'slope-n') node.slots = { body: paint }
    const id = (type: string) => Object.values(plain).find((node) => node.type === type)!.id
    let made = 0
    return {
      nodes: plain,
      ...planRoomResize({
        nodes: plain as never,
        siteId: id('site'),
        levelId: id('level'),
        current: from,
        next: to,
        newId: (type) => `${type}_new${made++}`,
      }),
    }
  }

  test('a flat room becomes a loft and back again', () => {
    const up = plan(room(), dormerLoft)
    expect(up.create.map(partKeyOf).sort()).toEqual(['cut-n', 'slope-n'])
    expect(up.remove).toEqual([])
    const down = plan(dormerLoft, room())
    expect(down.create).toEqual([])
    expect(down.remove).toHaveLength(2)
    const walls = down.update.filter((one) => one.id.startsWith('wall'))
    expect(
      walls.every((one) => 'topProfile' in one.data && one.data.topProfile === undefined),
    ).toBe(true)
  })

  test('a slope keeps its paint when its size changes, and is charged by its area', () => {
    const next = room({ slopes: [{ wall: 'n', low: 1.2, run: 1.2 }] })
    const { update, nodes } = plan(dormerLoft, next, 'library:paint')
    const slope = Object.values(nodes).find((node) => partKeyOf(node) === 'slope-n')!
    expect(update.find((one) => one.id === slope.id)!.data).not.toHaveProperty('slots')
    const [line] = serviceLines(nodes as never, dormerLoft, {
      walls: 100,
      ceiling: 100,
      floor: 100,
    })
    expect(line).toMatchObject({ id: 'ceiling' })
    expect(line!.area).toBeCloseTo(4 * 1.4 * Math.SQRT2)
  })

  test('a window where the roof would come down stops it, by name', () => {
    const { nodes: plain } = plan(room(), room())
    const all = Object.values(plain)
    const target = all.find((node) => (node as { name?: string }).name === 'Wall 1')!
    const glass = { id: 'window_a', type: 'window', position: [2, 1.5, 0], width: 1, height: 1.2 }
    const site = all.find((node) => node.type === 'site')!.id
    const level = all.find((node) => node.type === 'level')!.id
    expect(() =>
      planRoomResize({
        nodes: {
          ...plain,
          window_a: { ...glass, parentId: target.id, wallId: target.id },
        } as never,
        siteId: site,
        levelId: level,
        current: room(),
        next: dormerLoft,
        newId: (type) => `${type}_x`,
      }),
    ).toThrow('There is a window on Wall 1')
  })

  test('tall furniture stands out from under the slope, low furniture may go under it', () => {
    const at = { x: 0, z: -2.4, spin: 0 }
    const wardrobe = fitFloorItem(dormerLoft, { width: 1, depth: 0.6, height: 2 }, at)
    expect(wardrobe.z).toBeCloseTo(-2.5 + 1 + 0.32)
    const chest = fitFloorItem(dormerLoft, { width: 1, depth: 0.6, height: 0.8 }, at)
    expect(chest.z).toBeCloseTo(-2.5 + 0.32)
  })
})
