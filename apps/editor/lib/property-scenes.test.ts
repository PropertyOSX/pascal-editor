import { describe, expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveCeilingHeight } from '@pascal-app/core'
import { createSceneOperations } from '@pascal-app/mcp/operations'
import { SqliteSceneStore } from '@pascal-app/mcp/storage'
import { apiGraphSchema } from './graph-schema'
import { orbitView, propertyInput, surfaceView, wallView } from './property-rooms'
import { blankRoom, saveProperty } from './property-scenes'
import { STARTER_FLOOR } from './room-reset'

const room = { number: 1, width: 4, length: 5, height: 2.6 }
test('positive finite measurements and bounded count', () => {
  for (const n of [0, -2, NaN, Infinity]) {
    expect(propertyInput.safeParse({ rooms: [{ ...room, height: n }] }).success).toBe(false)
    expect(propertyInput.safeParse({ rooms: [{ ...room, width: n }] }).success).toBe(false)
  }
  expect(propertyInput.safeParse({ rooms: [] }).success).toBe(false)
})
test('a new room starts with the wood starter floor', () => {
  const slab = Object.values(blankRoom(room).nodes).find((n) => n.type === 'slab')!
  expect(slab.slots).toEqual({ surface: STARTER_FLOOR })
})
test('native envelope has measured clear height and internal spans', () => {
  const graph = blankRoom(room)
  const nodes = Object.values(graph.nodes)
  const walls = nodes.filter((n) => n.type === 'wall')
  expect(walls).toHaveLength(4)
  expect(nodes.filter((n) => ['door', 'window', 'item'].includes(n.type))).toHaveLength(0)
  const ceiling = nodes.find((n) => n.type === 'ceiling')!
  const slab = nodes.find((n) => n.type === 'slab')!
  expect(resolveCeilingHeight(ceiling, graph.nodes) - slab.elevation).toBeCloseTo(room.height)
  expect(
    walls.map((w) => Math.hypot(w.start[0] - w.end[0], w.start[1] - w.end[1]) - w.thickness),
  ).toEqual([4, 5, 4, 5].map((n) => expect.closeTo(n)))
})
test('independent SQLite scenes survive reopening and rename', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'propertyos-'))
  const open = () =>
    createSceneOperations({ store: new SqliteSceneStore({ databasePath: join(dir, 'test.db') }) })
  try {
    const ops = open()
    const projectId = await saveProperty(
      ops,
      { rooms: [room, { width: 6, length: 3, height: 3 }] },
      null,
    )
    const rooms = await ops.listScenes({ projectId })
    expect(rooms).toHaveLength(2)
    const first = rooms.find((s) => s.name === 'Room 1')!
    const second = rooms.find((s) => s.name === 'Room 2')!
    const before = await ops.loadStoredScene(first.id)
    await ops.renameStoredScene(first.id, 'Kitchen', { expectedVersion: first.version })
    const reopened = open()
    const after = await reopened.loadStoredScene(first.id)
    expect(after?.name).toBe('Kitchen')
    expect(after?.graph).toEqual(before?.graph)
    expect(apiGraphSchema.safeParse(after?.graph).success).toBe(true)
    const other = await reopened.loadStoredScene(second.id)
    expect(other?.name).toBe('Room 2')
    expect(other?.graph.rootNodeIds).not.toEqual(after?.graph.rootNodeIds)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('the orbit view starts inside its own zoom range and pans only within the room', () => {
  for (const dimensions of [room, { ...room, width: 0.6, length: 0.7, height: 1.2 }]) {
    const view = orbitView(dimensions)
    expect(view.minDistance).toBeGreaterThan(0)
    expect(view.start).toBeGreaterThan(view.minDistance)
    expect(view.start).toBeLessThan(view.maxDistance)
    expect(view.maxDistance).toBeGreaterThan(Math.hypot(dimensions.width, dimensions.length))
    expect(view.pan.x).toBe(dimensions.width / 2)
    expect(view.pan.z).toBe(dimensions.length / 2)
    expect(view.target.y).toBeLessThan(dimensions.height)
  }
})

test('each wall view faces its wall from inside the room side and frames all of it', () => {
  const eye = (i: number) => wallView(room, i, 50, 1.5)
  expect(eye(0).position.z).toBeGreaterThan(eye(0).target.z)
  expect(eye(1).position.x).toBeLessThan(eye(1).target.x)
  expect(eye(2).position.z).toBeLessThan(eye(2).target.z)
  expect(eye(3).position.x).toBeGreaterThan(eye(3).target.x)
  const tan = Math.tan((50 * Math.PI) / 360)
  for (let i = 0; i < 4; i++) {
    const span = i % 2 === 0 ? room.width : room.length
    expect(eye(i).distance * tan * 2).toBeGreaterThan(room.height)
    expect(eye(i).distance * tan * 1.5 * 2).toBeGreaterThan(span)
  }
})

test('floor is seen from above and ceiling from below, inside the room height', () => {
  const floor = surfaceView(room, 'floor', 50, 1.5)
  expect(floor.position.y).toBeGreaterThan(floor.target.y)
  const ceiling = surfaceView(room, 'ceiling', 50, 1.5)
  expect(ceiling.position.y).toBeGreaterThan(0)
  expect(ceiling.position.y).toBeLessThan(ceiling.target.y)
  expect(ceiling.target.y).toBe(room.height)
  expect(ceiling.fov).toBeGreaterThanOrEqual(40)
  expect(ceiling.fov).toBeLessThanOrEqual(100)
})

test('failed property creation rolls back only new scenes and reports cleanup failures', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'propertyos-'))
  try {
    const ops = createSceneOperations({
      store: new SqliteSceneStore({ databasePath: join(dir, 'test.db') }),
    })
    const existing = await saveProperty(ops, { rooms: [room] }, null)
    for (const failCleanup of [false, true]) {
      const saved: string[] = []
      const attempt = saveProperty(
        {
          ...ops,
          async saveScene(input) {
            if (saved.length === 2) throw Error('storage full')
            const meta = await ops.saveScene(input)
            saved.push(meta.id)
            return meta
          },
          async deleteStoredScene(id, options) {
            if (failCleanup && id === saved[0])
              await ops.renameStoredScene(id, 'Concurrent edit', options)
            return ops.deleteStoredScene(id, options)
          },
        },
        { rooms: [room, room, room] },
        null,
      )
      await expect(attempt).rejects.toThrow(failCleanup ? 'Incomplete rollback' : 'storage full')
      expect(saved).toHaveLength(2)
      expect(Boolean(await ops.loadStoredScene(saved[0]!))).toBe(failCleanup)
      expect(await ops.loadStoredScene(saved[1]!)).toBeFalsy()
      expect(await ops.listScenes({ projectId: existing })).toHaveLength(1)
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

describe('shaped rooms', () => {
  const shape = {
    cut: { corner: 'sw', width: 1.5, length: 2 },
    features: [
      { id: 'f1', kind: 'chimney', wall: 'n', from: 1.2, width: 1.4, depth: 0.35 },
      { id: 'f2', kind: 'alcove', wall: 'e', from: 1, width: 1, depth: 0.3 },
      { id: 'f3', kind: 'chimney', wall: 'w', from: 0, width: 0.8, depth: 0.4 },
    ],
  } as const
  test('Pascal encloses one room that follows every face', () => {
    const { nodes } = blankRoom({ width: 4, length: 5, height: 2.5, number: 1, shape } as never)
    const all = Object.values(nodes)
    const zones = all.filter((node) => node.type === 'zone')
    expect(zones).toHaveLength(1)
    expect(all.filter((node) => node.type === 'ceiling')).toHaveLength(1)
    expect(all.filter((node) => node.type === 'slab')).toHaveLength(1)
    expect(all.filter((node) => node.type === 'wall').length).toBeGreaterThan(14)
  })
})

test('a room can start with doors and windows, each in its own wall', () => {
  const graph = blankRoom({ ...room, shape: { cut: { corner: 'ne', width: 1, length: 1 } } }, [
    { kind: 'window', face: 'n', from: 0.5, width: 1.2, height: 1.1, sill: 0.9 },
    { kind: 'door', face: 'w', from: 0.2, width: 0.8, height: 2, sill: 0 },
    { kind: 'opening', face: 's', from: 1, width: 1.5, height: 2.1, sill: 0 },
  ])
  const nodes = Object.values(graph.nodes)
  const wallOf = (id: string) =>
    nodes.find((n) => n.type === 'wall' && n.children?.includes(id as never))!
  const window = nodes.find((n) => n.type === 'window')!
  const doors = nodes.filter((n) => n.type === 'door')
  expect(wallOf(window.id).name).toBe('Wall 1')
  // The wall's line starts half a wall outside the corner.
  expect(window.position[0]).toBeCloseTo(0.05 + 0.5 + 0.6)
  expect(doors.map((n) => [wallOf(n.id).name, n.openingKind, n.position[1]])).toEqual([
    ['Wall 6', 'door', 1],
    ['Wall 5', 'opening', 1.05],
  ])
  expect(() =>
    blankRoom(room, [{ kind: 'door', face: 'n', from: 3.5, width: 0.8, height: 2, sill: 0 }]),
  ).toThrow('wider than Wall 1')
})
