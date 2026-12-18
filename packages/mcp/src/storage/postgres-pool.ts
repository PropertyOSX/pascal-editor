import { type PgPoolLike, PostgresSceneStore } from './postgres-scene-store'

type PgModule = { default: { Pool: new (opts: { connectionString: string; max: number }) => PgPoolLike } }

const pools = new Map<string, Promise<PgPoolLike>>()

/** One shared connection pool per database URL; the tables are created on first use. */
export function getPostgresPool(connectionString: string): Promise<PgPoolLike> {
  let pool = pools.get(connectionString)
  if (!pool) {
    pool = (async () => {
      const pg = (await import('pg')) as unknown as PgModule
      const created = new pg.default.Pool({ connectionString, max: 5 })
      await PostgresSceneStore.migrate(created)
      return created
    })()
    pools.set(connectionString, pool)
    pool.catch(() => {
      if (pools.get(connectionString) === pool) pools.delete(connectionString)
    })
  }
  return pool
}
