import type { SceneStore } from './types'

export * from './disk-artifact-store'
export { getPostgresPool } from './postgres-pool'
export * from './postgres-scene-store'
export * from './slug'
export * from './sqlite-scene-store'
export * from './types'

/**
 * Factory for Pascal's local-first scene store.
 *
 * The store is backed by the runtime's built-in SQLite driver. By default it
 * writes to `~/.pascal/data/pascal.db`; set `PASCAL_DB_PATH` for an exact file
 * path or `PASCAL_DATA_DIR` for a directory containing `pascal.db`.
 *
 * With `PROPERTYOS_DATABASE_URL` and `PROPERTYOS_WORKSPACE` both set, scenes are kept in that
 * Postgres database instead, in the named workspace (one customer).
 */
export async function createSceneStore(env?: NodeJS.ProcessEnv): Promise<SceneStore> {
  const databaseUrl = env?.PROPERTYOS_DATABASE_URL
  const workspace = env?.PROPERTYOS_WORKSPACE
  if (databaseUrl && workspace) {
    const [{ PostgresSceneStore }, { getPostgresPool }] = await Promise.all([
      import('./postgres-scene-store'),
      import('./postgres-pool'),
    ])
    return new PostgresSceneStore({ pool: await getPostgresPool(databaseUrl), workspace })
  }
  const mod = await import('./sqlite-scene-store')
  return new mod.SqliteSceneStore({ env })
}
