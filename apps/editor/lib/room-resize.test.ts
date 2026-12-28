import { describe, expect, test } from 'bun:test'
import { parseRoomDims, planRoomResize, type RoomDims } from './room-resize'

const current: RoomDims = { width: 4, length: 5, height: 2.4 }
// `blankRoom`: wall axes half a 0.1 m wall outside the clear size, walls running clockwise from the north-west corner.
const x = 2.05
const z = 2.55
const walls = [
  ['wall_n', [-x, -z], [x, -z]],
  ['wall_e', [x, -z], [x, z]],
  ['wall_s', [x, z], [-x, z]],
  ['wall_w', [-x, z], [-x, -z]],
] as const

let made = 0
const newId = () => `wall_new${++made}`

function scene(extra: Record<string, unknown>[] = []) {
  const nodes: Record<string, Record<string, unknown> & { id: string; type: string }> = {
    site_1: {
      id: 'site_1',
      type: 'site',
      metadata: { propertyRoom: { ...current, number: 2 }, keep: true },
    },
    level_1: { id: 'level_1', type: 'level', parentId: 'building_1', height: 2.51 },
  }
  for (const [id, start, end] of walls)
    nodes[id] = { id, type: 'wall', parentId: 'level_1', start, end, thickness: 0.1, height: 2.51 }
  for (const node of extra) nodes[node.id as string] = node as never
  return nodes
}

const plan = (next: RoomDims, extra: Record<string, unknown>[] = []) =>
  planRoomResize({
    nodes: scene(extra),
    siteId: 'site_1',
    levelId: 'level_1',
    current,
    next,
    newId,
  }).update
const write = (writes: ReturnType<typeof plan>, id: string) => writes.find((w) => w.id === id)?.data

describe('resizing a rectangular room', () => {
  test('moves the four walls to the new clear size, each keeping its direction', () => {
    const writes = plan({ width: 6, length: 3, height: 2.4 })
    expect(write(writes, 'wall_n')).toMatchObject({ start: [-3.05, -1.55], end: [3.05, -1.55] })
    expect(write(writes, 'wall_e')).toMatchObject({ start: [3.05, -1.55], end: [3.05, 1.55] })
    expect(write(writes, 'wall_s')).toMatchObject({ start: [3.05, 1.55], end: [-3.05, 1.55] })
    expect(write(writes, 'wall_w')).toMatchObject({ start: [-3.05, 1.55], end: [-3.05, -1.55] })
  })

  test('a wall drawn the other way round keeps its way round', () => {
    const nodes = scene()
    nodes.wall_n = { ...nodes.wall_n!, start: [x, -z], end: [-x, -z] }
    const writes = planRoomResize({
      nodes,
      siteId: 'site_1',
      levelId: 'level_1',
      current,
      next: { width: 6, length: 3, height: 2.4 },
      newId,
    }).update
    expect(write(writes, 'wall_n')).toMatchObject({ start: [3.05, -1.55], end: [-3.05, -1.55] })
  })

  test('the ceiling height moves the storey plane and every wall, keeping the floor build-up', () => {
    const writes = plan({ width: 4, length: 5, height: 3 })
    expect(write(writes, 'level_1')?.height).toBeCloseTo(3.11, 6)
    expect(write(writes, 'wall_e')?.height).toBeCloseTo(3.11, 6)
  })

  test('the room record follows, and the rest of the site metadata is kept', () => {
    const metadata = write(plan({ width: 6, length: 3, height: 2.7 }), 'site_1')
      ?.metadata as Record<string, unknown>
    expect(metadata.keep).toBe(true)
    expect(metadata.propertyRoom).toEqual({ width: 6, length: 3, height: 2.7, number: 2 })
  })

  test('a door keeps its distance along the wall unless a shorter wall would lose it', () => {
    const writes = plan({ width: 2, length: 5, height: 2.4 }, [
      {
        id: 'door_a',
        type: 'door',
        parentId: 'wall_n',
        wallId: 'wall_n',
        width: 0.9,
        position: [3.5, 1, 0],
      },
      {
        id: 'door_b',
        type: 'door',
        parentId: 'wall_e',
        wallId: 'wall_e',
        width: 0.9,
        position: [1, 1, 0],
      },
    ])
    expect(write(writes, 'door_a')?.position).toEqual([2 - 0.45 - 0.05, 1, 0])
    expect(write(writes, 'door_b')).toBeUndefined()
  })

  test('furniture outside the new walls comes back in; furniture inside, and wall items, stay put', () => {
    const asset = { dimensions: [1, 1, 1] }
    const writes = plan({ width: 2, length: 2, height: 2.4 }, [
      { id: 'item_out', type: 'item', parentId: 'level_1', asset, position: [1.8, 0, -2] },
      { id: 'item_in', type: 'item', parentId: 'level_1', asset, position: [0.2, 0, 0.1] },
      {
        id: 'item_wall',
        type: 'item',
        parentId: 'level_1',
        asset: { attachTo: 'wall' },
        position: [9, 1, 9],
      },
      { id: 'item_on_table', type: 'item', parentId: 'item_in', asset, position: [9, 1, 9] },
    ])
    expect(write(writes, 'item_out')?.position).toEqual([0.95, 0, -0.95])
    expect(write(writes, 'item_in')).toBeUndefined()
    expect(write(writes, 'item_wall')).toBeUndefined()
    expect(write(writes, 'item_on_table')).toBeUndefined()
  })

  test('a room whose walls were changed by hand is refused', () => {
    const nodes = scene()
    nodes.wall_n = { ...nodes.wall_n!, end: [x, -z + 1] }
    expect(() =>
      planRoomResize({
        nodes,
        siteId: 'site_1',
        levelId: 'level_1',
        current,
        next: current,
        newId,
      }),
    ).toThrow('changed by hand')
  })
})

describe('changing the shape', () => {
  const chimney = {
    id: 'c1',
    kind: 'chimney',
    wall: 'n',
    from: 1.2,
    width: 1.6,
    depth: 0.4,
  } as const
  const withChimney: RoomDims = { ...current, shape: { features: [chimney] } }
  const paint = { slots: { interior: 'library:blue' }, faceRegions: [{ id: 'r' }] }
  const change = (
    next: RoomDims,
    extra: Record<string, unknown>[] = [],
    nodes = scene(extra),
    from = current,
  ) => planRoomResize({ nodes, siteId: 'site_1', levelId: 'level_1', current: from, next, newId })
  /** The scene after a plan, as the editor would hold it. */
  const after = (nodes: ReturnType<typeof scene>, done: ReturnType<typeof change>) => {
    const next = structuredClone(nodes)
    for (const { id, data } of done.update) next[id] = { ...next[id]!, ...data }
    for (const node of done.create) next[node.id] = node as never
    for (const id of done.remove) delete next[id]
    return next
  }
  const window = (at: number) => ({
    id: 'window_1',
    type: 'window',
    parentId: 'wall_n',
    wallId: 'wall_n',
    width: 0.8,
    position: [at, 1, 0],
  })

  test('a chimney breast keeps the wall and adds four, all in its paint', () => {
    const nodes = scene()
    nodes.wall_n = { ...nodes.wall_n!, ...paint }
    const done = change(withChimney, [], nodes)
    expect(done.remove).toEqual([])
    expect(done.create.map((wall) => wall.name)).toEqual([
      'Wall 1, chimney breast, left side',
      'Wall 1, chimney breast, front',
      'Wall 1, chimney breast, right side',
      'Wall 1, right alcove',
    ])
    for (const wall of done.create) expect(wall.slots).toEqual(paint.slots)
    expect(write(done.update, 'wall_n')).toMatchObject({
      start: [-x, -z],
      faceRegions: [],
      name: 'Wall 1, left alcove',
    })
    expect(write(done.update, 'wall_e')?.faceRegions).toBeUndefined()
  })

  test('taking it away again gives back the plain room', () => {
    const nodes = after(scene(), change(withChimney))
    const back = change(current, [], nodes, withChimney)
    expect(back.remove).toHaveLength(4)
    expect(back.create).toEqual([])
    const plain = after(nodes, back)
    expect(plain.wall_n).toMatchObject({ start: [-x, -z], end: [x, -z] })
    expect((plain.site_1!.metadata as any).propertyRoom).toEqual({ ...current, number: 2 })
  })

  test('a window beside it stays where it is, on the wall it is now on', () => {
    const left = change(withChimney, [window(0.6)])
    expect(write(left.update, 'window_1')).toBeUndefined()
    const right = change(withChimney, [window(3.5)])
    const alcove = right.create.find((wall) => wall.name === 'Wall 1, right alcove')!
    const moved = write(right.update, 'window_1')!
    expect(moved).toMatchObject({ parentId: alcove.id, wallId: alcove.id })
    // Still 3.5 m along the old wall's line.
    expect((alcove.start as number[])[0]! + (moved.position as number[])[0]!).toBeCloseTo(-x + 3.5)
  })

  test('a window where it would go stops it, in plain words', () => {
    expect(() => change(withChimney, [window(2)])).toThrow('There is a window on Wall 1')
  })

  test('a picture where it goes slides along instead', () => {
    const picture = {
      id: 'item_1',
      type: 'item',
      parentId: 'wall_n',
      position: [2, 1, 0],
      wallT: 0.5,
      asset: { attachTo: 'wall-side', dimensions: [0.5, 0.5, 0.05] },
    }
    const done = change(withChimney, [picture])
    expect(write(done.update, 'item_1')).toBeDefined()
  })

  test('an L moves furniture out of the missing corner and keeps both cut walls to themselves', () => {
    const chair = {
      id: 'item_c',
      type: 'item',
      parentId: 'level_1',
      position: [1.5, 0, 2],
      rotation: [0, 0, 0],
      asset: { dimensions: [0.6, 1, 0.6] },
    }
    const done = change({ ...current, shape: { cut: { corner: 'se', width: 1.5, length: 2 } } }, [
      chair,
    ])
    expect(done.create.map((wall) => wall.name)).toEqual(['Wall 3', 'Wall 4'])
    const [cx, , cz] = write(done.update, 'item_c')!.position as number[]
    expect(cx! < 0.5 || cz! < 0.5).toBe(true)
    expect(write(done.update, 'wall_s')).toMatchObject({ name: 'Wall 5' })
  })

  test('a picture keeps its place on a wall that moves along itself', () => {
    const nodes = after(scene(), change(withChimney))
    const front = Object.values(nodes).find(
      (node) => node.name === 'Wall 1, chimney breast, front',
    )!
    front.faceRegions = [{ id: 'r', finish: 'scene:mat_1' }]
    const wider = change({ ...withChimney, width: 5 }, [], nodes, withChimney)
    expect(wider.slide).toEqual([{ finish: 'scene:mat_1', by: expect.closeTo(-0.5, 6) }])
    const longer = change({ ...withChimney, length: 6 }, [], nodes, withChimney)
    expect(longer.slide).toEqual([])
  })

  test('an impossible shape is refused before anything is written', () => {
    expect(() => change({ ...current, shape: { features: [{ ...chimney, from: 3.5 }] } })).toThrow(
      'does not fit',
    )
  })
})

describe('typed dimensions', () => {
  test('accepts metres, with a comma or a point, rounded to the centimetre', () => {
    const result = parseRoomDims({ width: '4,5', length: ' 5.234 ', height: '2.4' })
    expect(result).toEqual({ ok: true, dims: { width: 4.5, length: 5.23, height: 2.4 } })
  })

  test('says what is wrong with an empty, text or out-of-range entry', () => {
    expect(parseRoomDims({ width: '', length: '4', height: '2.4' })).toEqual({
      ok: false,
      error: 'Width must be a number in metres.',
    })
    expect(parseRoomDims({ width: '4', length: 'long', height: '2.4' })).toMatchObject({
      ok: false,
    })
    expect(parseRoomDims({ width: '4', length: '4', height: '9' })).toEqual({
      ok: false,
      error: 'Ceiling height must be between 2 and 6 metres.',
    })
  })
})
