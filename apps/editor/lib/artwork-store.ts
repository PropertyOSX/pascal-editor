import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { customerDataDir } from './decoratus-customer-auth'
import type { Artwork } from './maker-layout'

// Each customer's private catalogue of wall artworks: the records, beside their rooms in the same database.
// The pictures themselves are in private storage behind the render service (artwork-service.ts).

type Pool = {
  query(text: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>
}

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS customer_designs (
  workspace_id TEXT NOT NULL,
  id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  record_json TEXT NOT NULL,
  PRIMARY KEY (workspace_id, id)
);
CREATE TABLE IF NOT EXISTS customer_design_access (
  access_id BIGSERIAL PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  design_id TEXT,
  action TEXT NOT NULL,
  at TEXT NOT NULL
);
`

export interface ArtworkStore {
  list(): Promise<Artwork[]>
  get(id: string): Promise<Artwork | null>
  put(artwork: Artwork): Promise<void>
  remove(id: string): Promise<void>
  /** Record that the back office opened this customer's work. */
  logAccess(action: string, artworkId: string | null): Promise<void>
}

let database: Promise<Pool> | null = null
async function connect(url: string): Promise<Pool> {
  if (!database) {
    database = (async () => {
      const { getPostgresPool } = await import('@pascal-app/mcp/storage')
      const pool = (await getPostgresPool(url)) as Pool
      await pool.query(SCHEMA)
      return pool
    })()
    database.catch(() => {
      database = null
    })
  }
  return database
}

export function postgresArtworks(pool: Pool, workspace: string): ArtworkStore {
  const read = (row: Record<string, unknown>) => JSON.parse(String(row.record_json)) as Artwork
  return {
    async list() {
      const { rows } = await pool.query(
        'SELECT record_json FROM customer_designs WHERE workspace_id = $1 ORDER BY created_at DESC',
        [workspace],
      )
      return rows.map(read)
    },
    async get(id) {
      const { rows } = await pool.query(
        'SELECT record_json FROM customer_designs WHERE workspace_id = $1 AND id = $2',
        [workspace, id],
      )
      return rows[0] ? read(rows[0]) : null
    },
    async put(artwork) {
      await pool.query(
        `INSERT INTO customer_designs (workspace_id, id, created_at, record_json) VALUES ($1, $2, $3, $4)
         ON CONFLICT (workspace_id, id) DO UPDATE SET record_json = EXCLUDED.record_json`,
        [workspace, artwork.id, artwork.createdAt, JSON.stringify(artwork)],
      )
    },
    async remove(id) {
      await pool.query('DELETE FROM customer_designs WHERE workspace_id = $1 AND id = $2', [
        workspace,
        id,
      ])
    },
    async logAccess(action, artworkId) {
      await pool.query(
        'INSERT INTO customer_design_access (workspace_id, design_id, action, at) VALUES ($1, $2, $3, $4)',
        [workspace, artworkId, action, new Date().toISOString()],
      )
    },
  }
}

/** Kept in one file, for running the studio without a database. */
function fileArtworks(workspace: string): ArtworkStore {
  const folder = customerDataDir(workspace)
  const file = join(folder, 'designs.json')
  const load = async (): Promise<Artwork[]> => {
    try {
      return JSON.parse(await readFile(file, 'utf8')) as Artwork[]
    } catch {
      return []
    }
  }
  const save = async (artworks: Artwork[]) => {
    await mkdir(folder, { recursive: true })
    await writeFile(file, JSON.stringify(artworks))
  }
  return {
    list: load,
    get: async (id) => (await load()).find((artwork) => artwork.id === id) ?? null,
    async put(artwork) {
      await save([artwork, ...(await load()).filter((other) => other.id !== artwork.id)])
    },
    remove: async (id) => save((await load()).filter((artwork) => artwork.id !== id)),
    async logAccess(action, artworkId) {
      console.info('[artworks] back office', action, artworkId ?? '')
    },
  }
}

export async function artworkStoreFor(workspace: string, env = process.env): Promise<ArtworkStore> {
  if (!/^[a-f0-9]{64}$/.test(workspace)) throw Error('Invalid workspace')
  const url = env.PROPERTYOS_DATABASE_URL
  return url ? postgresArtworks(await connect(url), workspace) : fileArtworks(workspace)
}
