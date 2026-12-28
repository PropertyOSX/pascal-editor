import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { customerDataDir } from './decoratus-customer-auth'
import type { Design } from './maker-layout'

// Each customer's private catalogue of wall designs: the records, beside their rooms in the same database.
// The pictures themselves are in private storage behind the render service (design-service.ts).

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

export interface DesignStore {
  list(): Promise<Design[]>
  get(id: string): Promise<Design | null>
  put(design: Design): Promise<void>
  remove(id: string): Promise<void>
  /** Record that the back office opened this customer's work. */
  logAccess(action: string, designId: string | null): Promise<void>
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

export function postgresDesigns(pool: Pool, workspace: string): DesignStore {
  const read = (row: Record<string, unknown>) => JSON.parse(String(row.record_json)) as Design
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
    async put(design) {
      await pool.query(
        `INSERT INTO customer_designs (workspace_id, id, created_at, record_json) VALUES ($1, $2, $3, $4)
         ON CONFLICT (workspace_id, id) DO UPDATE SET record_json = EXCLUDED.record_json`,
        [workspace, design.id, design.createdAt, JSON.stringify(design)],
      )
    },
    async remove(id) {
      await pool.query('DELETE FROM customer_designs WHERE workspace_id = $1 AND id = $2', [
        workspace,
        id,
      ])
    },
    async logAccess(action, designId) {
      await pool.query(
        'INSERT INTO customer_design_access (workspace_id, design_id, action, at) VALUES ($1, $2, $3, $4)',
        [workspace, designId, action, new Date().toISOString()],
      )
    },
  }
}

/** Kept in one file, for running the studio without a database. */
function fileDesigns(workspace: string): DesignStore {
  const folder = customerDataDir(workspace)
  const file = join(folder, 'designs.json')
  const load = async (): Promise<Design[]> => {
    try {
      return JSON.parse(await readFile(file, 'utf8')) as Design[]
    } catch {
      return []
    }
  }
  const save = async (designs: Design[]) => {
    await mkdir(folder, { recursive: true })
    await writeFile(file, JSON.stringify(designs))
  }
  return {
    list: load,
    get: async (id) => (await load()).find((design) => design.id === id) ?? null,
    async put(design) {
      await save([design, ...(await load()).filter((other) => other.id !== design.id)])
    },
    remove: async (id) => save((await load()).filter((design) => design.id !== id)),
    async logAccess(action, designId) {
      console.info('[designs] back office', action, designId ?? '')
    },
  }
}

export async function designStoreFor(workspace: string, env = process.env): Promise<DesignStore> {
  if (!/^[a-f0-9]{64}$/.test(workspace)) throw Error('Invalid workspace')
  const url = env.PROPERTYOS_DATABASE_URL
  return url ? postgresDesigns(await connect(url), workspace) : fileDesigns(workspace)
}
