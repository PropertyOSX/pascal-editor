import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { SQL } from 'bun'
import type { SceneGraph } from '@pascal-app/core/clone-scene-graph'
import {
  type PgPoolLike,
  PostgresSceneStore,
} from './postgres-scene-store'
import { SceneInvalidError, SceneVersionConflictError } from './types'

const url = process.env.TEST_DATABASE_URL
const run = url ? describe : describe.skip

function graph(extra = 0): SceneGraph {
  const nodes: Record<string, unknown> = {
    site_abc: { object: 'node', id: 'site_abc', type: 'site', parentId: null, visible: true, metadata: {} },
  }
  for (let i = 0; i < extra; i++) {
    nodes[`wall_${i}`] = { object: 'node', id: `wall_${i}`, type: 'wall', parentId: 'site_abc', visible: true, metadata: {} }
  }
  return { nodes, rootNodeIds: ['site_abc'] } as unknown as SceneGraph
}

let sql: SQL
let pool: PgPoolLike
const a = 'customer-aaaaaaaa'
const b = 'customer-bbbbbbbb'
const store = (workspace: string) => new PostgresSceneStore({ pool, workspace })

run('PostgresSceneStore', () => {
  beforeAll(async () => {
    sql = new SQL(url as string)
    pool = {
      query: async (text, params) => ({ rows: (await sql.unsafe(text, params as never[])) as never }),
      connect: async () => {
        const c = await sql.reserve()
        return {
          query: async (text, params) => ({ rows: (await c.unsafe(text, params as never[])) as never }),
          release: () => c.release(),
        }
      },
    }
    await PostgresSceneStore.migrate(pool)
    await pool.query('DELETE FROM scenes WHERE workspace_id IN ($1, $2)', [a, b])
  })
  afterAll(async () => {
    await pool.query('DELETE FROM scenes WHERE workspace_id IN ($1, $2)', [a, b])
    await sql.close()
  })

  test('a saved room is still there for a brand new store (survives a redeploy)', async () => {
    const saved = await store(a).save({ id: 'living-room', name: 'Living room', graph: graph(3) })
    expect(saved.version).toBe(1)
    const loaded = await store(a).load('living-room')
    expect(loaded?.name).toBe('Living room')
    expect(Object.keys(loaded?.graph.nodes ?? {})).toHaveLength(4)
    expect(loaded?.graphHash).toBe(saved.graphHash)
  })

  test('one customer never sees another customer\'s rooms', async () => {
    await store(a).save({ id: 'private-room', name: 'Mine', graph: graph() })
    expect(await store(b).load('private-room')).toBeNull()
    expect((await store(b).list()).map((s) => s.id)).not.toContain('private-room')
    expect((await store(b).delete('private-room')).deleted).toBe(false)
    expect(await store(a).load('private-room')).not.toBeNull()
  })

  test('two customers can use the same room id', async () => {
    await store(a).save({ id: 'kitchen', name: 'A kitchen', graph: graph() })
    await store(b).save({ id: 'kitchen', name: 'B kitchen', graph: graph(2) })
    expect((await store(a).load('kitchen'))?.name).toBe('A kitchen')
    expect((await store(b).load('kitchen'))?.name).toBe('B kitchen')
  })

  test('saving again bumps the version and checks expectedVersion', async () => {
    await store(a).save({ id: 'bedroom', name: 'Bedroom', graph: graph() })
    const second = await store(a).save({ id: 'bedroom', name: 'Bedroom', graph: graph(1), expectedVersion: 1 })
    expect(second.version).toBe(2)
    await expect(
      store(a).save({ id: 'bedroom', name: 'Bedroom', graph: graph(), expectedVersion: 1 }),
    ).rejects.toBeInstanceOf(SceneVersionConflictError)
  })

  test('refuses to overwrite an existing id without expectedVersion', async () => {
    await store(a).save({ id: 'hall', name: 'Hall', graph: graph() })
    await expect(store(a).save({ id: 'hall', name: 'Hall', graph: graph() })).rejects.toBeInstanceOf(SceneInvalidError)
  })

  test('rename, version history and delete', async () => {
    await store(a).save({ id: 'study', name: 'Study', graph: graph() })
    const renamed = await store(a).rename('study', 'Home office')
    expect(renamed.version).toBe(2)
    expect((await store(a).load('study'))?.name).toBe('Home office')
    const { rows } = await pool.query(
      'SELECT count(*)::int AS n FROM scene_revisions WHERE workspace_id = $1 AND scene_id = $2',
      [a, 'study'],
    )
    expect(Number(rows[0]?.n)).toBe(2)
    expect((await store(a).delete('study')).deleted).toBe(true)
    expect(await store(a).load('study')).toBeNull()
  })

  test('list is newest first and respects the limit', async () => {
    const listed = await store(a).list({ limit: 2 })
    expect(listed.length).toBeLessThanOrEqual(2)
    const all = await store(a).list()
    const times = all.map((s) => s.updatedAt)
    expect([...times].sort().reverse()).toEqual(times)
  })

  test('scene events append and list in order', async () => {
    await store(a).save({ id: 'events-room', name: 'Events', graph: graph() })
    const one = await store(a).appendSceneEvent({ sceneId: 'events-room', version: 1, kind: 'edit', graph: graph() })
    const two = await store(a).appendSceneEvent({ sceneId: 'events-room', version: 1, kind: 'edit', graph: graph(1) })
    expect(two.eventId).toBeGreaterThan(one.eventId)
    const after = await store(a).listSceneEvents('events-room', { afterEventId: one.eventId })
    expect(after.map((e) => e.eventId)).toEqual([two.eventId])
  })

  test('rejects a workspace name that could be guessed or abused', () => {
    expect(() => new PostgresSceneStore({ pool, workspace: "x'; DROP TABLE scenes;--" })).toThrow()
    expect(() => new PostgresSceneStore({ pool, workspace: 'short' })).toThrow()
  })
})
