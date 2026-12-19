import { createHash } from 'node:crypto'
import type { SceneGraph } from '@pascal-app/core/clone-scene-graph'
import { z } from 'zod'
import { generateSlug, isValidSlug, sanitizeSlug } from './slug'
import {
  KEEP_REVISIONS,
  type ProjectCreateOptions,
  type ProjectStatus,
  revisionLimit,
  type SceneDeleteResult,
  type SceneEvent,
  type SceneEventAppendOptions,
  type SceneEventListOptions,
  SceneInvalidError,
  type SceneListOptions,
  type SceneMeta,
  type SceneMutateOptions,
  SceneNotFoundError,
  type SceneRevisionListOptions,
  type SceneRevisionMeta,
  type SceneSaveOptions,
  type SceneStore,
  SceneTooLargeError,
  SceneVersionConflictError,
  type SceneVersionStamp,
  type SceneWithGraph,
} from './types'

const DEFAULT_MAX_SCENE_BYTES = 10 * 1024 * 1024
const DEFAULT_LIST_LIMIT = 100
const MAX_NAME_LENGTH = 200
const WORKSPACE_PATTERN = /^[a-z0-9][a-z0-9_-]{7,127}$/

/** The part of a `pg` client the store uses, so tests and hosts can supply their own. */
export interface PgQueryable {
  query(text: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>
}

export interface PgPoolLike extends PgQueryable {
  connect(): Promise<PgQueryable & { release(): void }>
}

export interface PostgresSceneStoreOptions {
  pool: PgPoolLike
  /**
   * One customer's private space. Every table is keyed by it and every query filters on it, so two
   * customers never see each other's rooms even though they share one database.
   */
  workspace: string
  maxSceneBytes?: number
}

interface SceneRow {
  id: string
  name: string
  project_id: string | null
  owner_id: string | null
  thumbnail_url: string | null
  version: number | string
  created_at: string
  updated_at: string
  size_bytes: number | string
  node_count: number | string
  graph_json: string
}

interface ProjectPlaceholder {
  id: string
  name: string
  ownerId: string | null
  createdAt: string
}

const GraphSchema = z.object({
  nodes: z.record(z.string(), z.unknown()),
  rootNodeIds: z.array(z.string()),
  collections: z.record(z.string(), z.unknown()).optional(),
  materials: z.record(z.string(), z.unknown()).optional(),
  installedPlugins: z.array(z.string()).optional(),
})

const SCENE_COLUMNS = `id, name, project_id, owner_id, thumbnail_url, version,
  created_at, updated_at, size_bytes, node_count, graph_json`

export const POSTGRES_SCENE_SCHEMA = `
CREATE TABLE IF NOT EXISTS scenes (
  workspace_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(name) >= 1 AND length(name) <= 200),
  project_id TEXT,
  owner_id TEXT,
  thumbnail_url TEXT,
  version INTEGER NOT NULL CHECK (version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
  node_count INTEGER NOT NULL CHECK (node_count >= 0),
  graph_json TEXT NOT NULL,
  PRIMARY KEY (workspace_id, id)
);
CREATE INDEX IF NOT EXISTS scenes_workspace_updated_idx ON scenes(workspace_id, updated_at DESC);
CREATE TABLE IF NOT EXISTS scene_revisions (
  workspace_id TEXT NOT NULL,
  scene_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 1),
  graph_json TEXT NOT NULL,
  author_kind TEXT NOT NULL,
  author_id TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, scene_id, version),
  FOREIGN KEY (workspace_id, scene_id) REFERENCES scenes(workspace_id, id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS scene_events (
  event_id BIGSERIAL PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  scene_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 1),
  kind TEXT NOT NULL,
  created_at TEXT NOT NULL,
  graph_json TEXT NOT NULL,
  FOREIGN KEY (workspace_id, scene_id) REFERENCES scenes(workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS scene_events_scene_event_idx ON scene_events(workspace_id, scene_id, event_id);
CREATE TABLE IF NOT EXISTS project_names (
  workspace_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(name) >= 1 AND length(name) <= 80),
  PRIMARY KEY (workspace_id, project_id)
);
`

function editorUrlForScene(id: string): string {
  const origin = process.env.PASCAL_EDITOR_ORIGIN?.replace(/\/$/, '')
  return origin ? `${origin}/scene/${encodeURIComponent(id)}` : `/editor/${id}`
}

function hashGraphJson(graphJson: string): string {
  return createHash('sha256').update(graphJson).digest('hex')
}

function rowToMeta(row: SceneRow): SceneMeta {
  const editorUrl = editorUrlForScene(row.id)
  return {
    id: row.id,
    name: row.name,
    projectId: row.project_id,
    ownerId: row.owner_id,
    thumbnailUrl: row.thumbnail_url,
    version: Number(row.version),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    sizeBytes: Number(row.size_bytes),
    nodeCount: Number(row.node_count),
    editorUrl,
    url: editorUrl,
    published: true,
    graphHash: hashGraphJson(row.graph_json),
  }
}

function rowToProjectStatus(row: SceneRow): ProjectStatus {
  const editorUrl = editorUrlForScene(row.id)
  const version = Number(row.version)
  return {
    id: row.id,
    projectId: row.project_id ?? row.id,
    name: row.name,
    editorUrl,
    url: editorUrl,
    ownerId: row.owner_id,
    thumbnailUrl: row.thumbnail_url,
    publishedVersion: version,
    latestVersion: version,
    draftVersion: null,
    browserVisibleVersion: version,
    version,
    isEmpty: Number(row.node_count) === 0,
    sizeBytes: Number(row.size_bytes),
    nodeCount: Number(row.node_count),
    graphHash: hashGraphJson(row.graph_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function placeholderToProjectStatus(project: ProjectPlaceholder): ProjectStatus {
  const editorUrl = editorUrlForScene(project.id)
  return {
    id: project.id,
    projectId: project.id,
    name: project.name,
    editorUrl,
    url: editorUrl,
    ownerId: project.ownerId,
    thumbnailUrl: null,
    publishedVersion: null,
    latestVersion: null,
    draftVersion: null,
    browserVisibleVersion: null,
    version: 0,
    isEmpty: true,
    sizeBytes: 0,
    nodeCount: 0,
    graphHash: null,
    createdAt: project.createdAt,
    updatedAt: project.createdAt,
  }
}

function assertValidName(name: string): void {
  if (typeof name !== 'string') throw new SceneInvalidError('Scene name must be a string')
  if (name.trim().length < 1 || name.length > MAX_NAME_LENGTH) {
    throw new SceneInvalidError(
      `Scene name must be 1-${MAX_NAME_LENGTH} characters (got ${name.length})`,
    )
  }
}

function parseGraph(raw: string, context: string): SceneGraph {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    throw new SceneInvalidError(
      `Failed to parse scene graph for ${context}: ${err instanceof Error ? err.message : String(err)}`,
    )
  }
  const result = GraphSchema.safeParse(parsed)
  if (!result.success) {
    throw new SceneInvalidError(`Scene graph for ${context} has invalid shape: ${result.error}`)
  }
  for (const [nodeId, node] of Object.entries(result.data.nodes)) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) {
      throw new SceneInvalidError(`Scene graph for ${context} has non-object node at "${nodeId}"`)
    }
    const typeField = (node as { type?: unknown }).type
    if (typeof typeField !== 'string' || typeField.length === 0) {
      throw new SceneInvalidError(
        `Scene graph for ${context} has node "${nodeId}" missing a string "type"`,
      )
    }
  }
  return result.data as SceneGraph
}

/**
 * Postgres-backed `SceneStore`: the same behaviour as the SQLite store, kept in a database that
 * survives redeploys. Each store instance is one workspace (one customer).
 */
export class PostgresSceneStore implements SceneStore {
  readonly backend = 'postgres' as const

  private readonly pool: PgPoolLike
  private readonly workspace: string
  private readonly maxSceneBytes: number
  private readonly projectPlaceholders = new Map<string, ProjectPlaceholder>()

  constructor(opts: PostgresSceneStoreOptions) {
    if (!WORKSPACE_PATTERN.test(opts.workspace)) {
      throw new SceneInvalidError('workspace must be 8-128 characters of a-z, 0-9, "-" or "_"')
    }
    this.pool = opts.pool
    this.workspace = opts.workspace
    this.maxSceneBytes = opts.maxSceneBytes ?? DEFAULT_MAX_SCENE_BYTES
  }

  /** Creates the tables if they do not exist. Safe to run on every start. */
  static async migrate(pool: PgQueryable): Promise<void> {
    await pool.query(POSTGRES_SCENE_SCHEMA)
  }

  async createProject(opts: ProjectCreateOptions): Promise<ProjectStatus> {
    assertValidName(opts.name)
    const id = opts.id ? sanitizeSlug(opts.id) : await this.generateUniqueId()
    if (!isValidSlug(id)) {
      throw new SceneInvalidError(`Invalid project id after sanitization: "${id}"`)
    }
    if (await this.getRow(this.pool, id)) {
      throw new SceneInvalidError(`Project with id "${id}" already exists`)
    }
    const project: ProjectPlaceholder = {
      id,
      name: opts.name,
      ownerId: opts.ownerId ?? null,
      createdAt: new Date().toISOString(),
    }
    this.projectPlaceholders.set(id, project)
    return placeholderToProjectStatus(project)
  }

  async getProjectStatus(id: string): Promise<ProjectStatus | null> {
    const safeId = sanitizeSlug(id)
    const row = await this.getRow(this.pool, safeId)
    if (row) return rowToProjectStatus(row)
    const placeholder = this.projectPlaceholders.get(safeId)
    return placeholder ? placeholderToProjectStatus(placeholder) : null
  }

  private async pruneRevisions(db: PgQueryable, sceneId: string, newest: number) {
    await db.query(
      'DELETE FROM scene_revisions WHERE workspace_id = $1 AND scene_id = $2 AND version <= $3',
      [this.workspace, sceneId, newest - KEEP_REVISIONS],
    )
  }

  async save(opts: SceneSaveOptions): Promise<SceneMeta> {
    assertValidName(opts.name)
    if (!opts.graph || typeof opts.graph !== 'object') {
      throw new SceneInvalidError('graph is required')
    }
    const providedId = opts.id
    const id = providedId ? sanitizeSlug(providedId) : await this.generateUniqueId()
    if (!isValidSlug(id)) {
      throw new SceneInvalidError(`Invalid scene id after sanitization: "${id}"`)
    }
    const graphJson = JSON.stringify(opts.graph)
    const sizeBytes = Buffer.byteLength(graphJson, 'utf8')
    if (sizeBytes > this.maxSceneBytes) {
      throw new SceneTooLargeError(
        `Scene "${id}" is ${sizeBytes} bytes, exceeds cap of ${this.maxSceneBytes} bytes`,
      )
    }
    const nodeCount = Object.keys(opts.graph.nodes ?? {}).length

    const saved = await this.transaction(async (db) => {
      const existing = await this.getRow(db, id, true)
      const placeholder = this.projectPlaceholders.get(id)
      if (existing && providedId !== undefined && opts.expectedVersion === undefined) {
        throw new SceneInvalidError(
          `Scene with id "${id}" already exists. Pass a different id or provide expectedVersion to overwrite.`,
        )
      }
      if (opts.expectedVersion !== undefined) {
        const currentVersion = existing ? Number(existing.version) : 0
        if (currentVersion !== opts.expectedVersion) {
          throw new SceneVersionConflictError(
            `Scene "${id}" version mismatch: expected ${opts.expectedVersion}, got ${currentVersion}`,
          )
        }
      }
      const now = new Date().toISOString()
      const version = (existing ? Number(existing.version) : 0) + 1
      const createdAt = existing?.created_at ?? placeholder?.createdAt ?? now
      const projectId = opts.projectId ?? existing?.project_id ?? (placeholder ? id : null)
      const ownerId = opts.ownerId ?? existing?.owner_id ?? placeholder?.ownerId ?? null
      const thumbnailUrl = opts.thumbnailUrl ?? existing?.thumbnail_url ?? null

      await db.query(
        `INSERT INTO scenes (workspace_id, id, name, project_id, owner_id, thumbnail_url, version,
                             created_at, updated_at, size_bytes, node_count, graph_json)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (workspace_id, id) DO UPDATE SET
           name = EXCLUDED.name, project_id = EXCLUDED.project_id, owner_id = EXCLUDED.owner_id,
           thumbnail_url = EXCLUDED.thumbnail_url, version = EXCLUDED.version,
           updated_at = EXCLUDED.updated_at, size_bytes = EXCLUDED.size_bytes,
           node_count = EXCLUDED.node_count, graph_json = EXCLUDED.graph_json`,
        [
          this.workspace,
          id,
          opts.name,
          projectId,
          ownerId,
          thumbnailUrl,
          version,
          createdAt,
          now,
          sizeBytes,
          nodeCount,
          graphJson,
        ],
      )
      await db.query(
        `INSERT INTO scene_revisions (workspace_id, scene_id, version, graph_json, author_kind, author_id, created_at)
         VALUES ($1,$2,$3,$4,'mcp',$5,$6)`,
        [this.workspace, id, version, graphJson, ownerId, now],
      )
      await this.pruneRevisions(db, id, version)
      const editorUrl = editorUrlForScene(id)
      const meta: SceneMeta = {
        id,
        name: opts.name,
        projectId,
        ownerId,
        thumbnailUrl,
        version,
        createdAt,
        updatedAt: now,
        sizeBytes,
        nodeCount,
        editorUrl,
        url: editorUrl,
        published: true,
        graphHash: hashGraphJson(graphJson),
      }
      return meta
    })
    this.projectPlaceholders.delete(id)
    return saved
  }

  async load(id: string): Promise<SceneWithGraph | null> {
    const row = await this.getRow(this.pool, sanitizeSlug(id))
    if (!row) return null
    return { ...rowToMeta(row), graph: parseGraph(row.graph_json, row.id) }
  }

  async getSceneVersion(id: string): Promise<SceneVersionStamp | null> {
    const { rows } = await this.pool.query(
      'SELECT version, updated_at FROM scenes WHERE workspace_id = $1 AND id = $2',
      [this.workspace, sanitizeSlug(id)],
    )
    const row = rows[0]
    return row ? { version: Number(row.version), updatedAt: String(row.updated_at) } : null
  }

  async list(opts: SceneListOptions = {}): Promise<SceneMeta[]> {
    const clauses = ['workspace_id = $1']
    const params: unknown[] = [this.workspace]
    if (opts.projectId !== undefined) {
      params.push(opts.projectId)
      clauses.push(`project_id = $${params.length}`)
    }
    if (opts.ownerId !== undefined) {
      params.push(opts.ownerId)
      clauses.push(`owner_id = $${params.length}`)
    }
    const requested = opts.limit ?? DEFAULT_LIST_LIMIT
    params.push(Number.isInteger(requested) && requested >= 0 ? requested : 0)
    const { rows } = await this.pool.query(
      `SELECT ${SCENE_COLUMNS} FROM scenes WHERE ${clauses.join(' AND ')}
        ORDER BY updated_at DESC, id ASC LIMIT $${params.length}`,
      params,
    )
    return rows.map((row) => rowToMeta(row as unknown as SceneRow))
  }

  async delete(id: string, opts: SceneMutateOptions = {}): Promise<SceneDeleteResult> {
    const safeId = sanitizeSlug(id)
    return this.transaction(async (db) => {
      const existing = await this.getRow(db, safeId, true)
      if (!existing) return { deleted: false, hidden: false }
      if (opts.expectedVersion !== undefined && Number(existing.version) !== opts.expectedVersion) {
        throw new SceneVersionConflictError(
          `Scene "${safeId}" version mismatch: expected ${opts.expectedVersion}, got ${existing.version}`,
        )
      }
      await db.query('DELETE FROM scenes WHERE workspace_id = $1 AND id = $2', [
        this.workspace,
        safeId,
      ])
      return { deleted: true, hidden: false }
    })
  }

  async rename(id: string, newName: string, opts: SceneMutateOptions = {}): Promise<SceneMeta> {
    assertValidName(newName)
    const safeId = sanitizeSlug(id)
    return this.transaction(async (db) => {
      const existing = await this.getRow(db, safeId, true)
      if (!existing) throw new SceneNotFoundError(`Scene "${safeId}" not found`)
      const current = Number(existing.version)
      if (opts.expectedVersion !== undefined && current !== opts.expectedVersion) {
        throw new SceneVersionConflictError(
          `Scene "${safeId}" version mismatch: expected ${opts.expectedVersion}, got ${current}`,
        )
      }
      const now = new Date().toISOString()
      const nextVersion = current + 1
      await db.query(
        'UPDATE scenes SET name = $1, version = $2, updated_at = $3 WHERE workspace_id = $4 AND id = $5',
        [newName, nextVersion, now, this.workspace, safeId],
      )
      await db.query(
        `INSERT INTO scene_revisions (workspace_id, scene_id, version, graph_json, author_kind, author_id, created_at)
         VALUES ($1,$2,$3,$4,'mcp',$5,$6)`,
        [this.workspace, safeId, nextVersion, existing.graph_json, existing.owner_id, now],
      )
      await this.pruneRevisions(db, safeId, nextVersion)
      return { ...rowToMeta(existing), name: newName, version: nextVersion, updatedAt: now }
    })
  }

  async appendSceneEvent(opts: SceneEventAppendOptions): Promise<SceneEvent> {
    const safeId = sanitizeSlug(opts.sceneId)
    return this.transaction(async (db) => {
      if (!(await this.getRow(db, safeId, true))) {
        throw new SceneNotFoundError(`Scene "${safeId}" not found`)
      }
      const now = new Date().toISOString()
      const { rows } = await db.query(
        `INSERT INTO scene_events (workspace_id, scene_id, version, kind, created_at, graph_json)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING event_id`,
        [this.workspace, safeId, opts.version, opts.kind, now, JSON.stringify(opts.graph)],
      )
      return {
        eventId: Number(rows[0]?.event_id),
        sceneId: safeId,
        version: opts.version,
        kind: opts.kind,
        createdAt: now,
        graph: opts.graph,
      }
    })
  }

  async listSceneEvents(sceneId: string, opts: SceneEventListOptions = {}): Promise<SceneEvent[]> {
    const afterEventId = Math.max(0, opts.afterEventId ?? 0)
    const requested = opts.limit ?? 100
    const limit = Number.isInteger(requested) && requested > 0 ? requested : 100
    const safeId = sanitizeSlug(sceneId)
    const { rows } = await this.pool.query(
      `SELECT event_id, scene_id, version, kind, created_at, graph_json FROM scene_events
        WHERE workspace_id = $1 AND scene_id = $2 AND event_id > $3
        ORDER BY event_id ASC LIMIT $4`,
      [this.workspace, safeId, afterEventId, limit],
    )
    return rows.map((row) => ({
      eventId: Number(row.event_id),
      sceneId: String(row.scene_id),
      version: Number(row.version),
      kind: String(row.kind),
      createdAt: String(row.created_at),
      graph: parseGraph(String(row.graph_json), `${row.scene_id}@${row.version}`),
    }))
  }

  async listRevisions(
    sceneId: string,
    opts: SceneRevisionListOptions = {},
  ): Promise<SceneRevisionMeta[]> {
    const { rows } = await this.pool.query(
      `SELECT version, author_kind, created_at, length(graph_json) AS size_bytes
         FROM scene_revisions
        WHERE workspace_id = $1 AND scene_id = $2
        ORDER BY version DESC LIMIT $3`,
      [this.workspace, sanitizeSlug(sceneId), revisionLimit(opts.limit)],
    )
    return rows.map((row) => ({
      version: Number(row.version),
      createdAt: String(row.created_at),
      authorKind: String(row.author_kind),
      sizeBytes: Number(row.size_bytes),
    }))
  }

  async listProjectNames(): Promise<Record<string, string>> {
    const { rows } = await this.pool.query(
      'SELECT project_id, name FROM project_names WHERE workspace_id = $1',
      [this.workspace],
    )
    return Object.fromEntries(rows.map((row) => [String(row.project_id), String(row.name)]))
  }

  async setProjectName(projectId: string, name: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO project_names (workspace_id, project_id, name) VALUES ($1, $2, $3)
       ON CONFLICT (workspace_id, project_id) DO UPDATE SET name = EXCLUDED.name`,
      [this.workspace, projectId, name],
    )
  }

  async deleteProjectName(projectId: string): Promise<void> {
    await this.pool.query('DELETE FROM project_names WHERE workspace_id = $1 AND project_id = $2', [
      this.workspace,
      projectId,
    ])
  }

  async loadRevision(sceneId: string, version: number): Promise<SceneGraph | null> {
    const safeId = sanitizeSlug(sceneId)
    const { rows } = await this.pool.query(
      `SELECT graph_json FROM scene_revisions
        WHERE workspace_id = $1 AND scene_id = $2 AND version = $3`,
      [this.workspace, safeId, version],
    )
    const row = rows[0]
    return row ? parseGraph(String(row.graph_json), `${safeId}@${version}`) : null
  }

  private async getRow(db: PgQueryable, id: string, lock = false): Promise<SceneRow | null> {
    const { rows } = await db.query(
      `SELECT ${SCENE_COLUMNS} FROM scenes WHERE workspace_id = $1 AND id = $2${lock ? ' FOR UPDATE' : ''}`,
      [this.workspace, id],
    )
    return (rows[0] as unknown as SceneRow | undefined) ?? null
  }

  private async transaction<T>(fn: (db: PgQueryable) => Promise<T>): Promise<T> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const result = await fn(client)
      await client.query('COMMIT')
      return result
    } catch (err) {
      try {
        await client.query('ROLLBACK')
      } catch {
        // Keep the original failure.
      }
      throw err
    } finally {
      client.release()
    }
  }

  private async generateUniqueId(): Promise<string> {
    for (let attempt = 0; attempt < 20; attempt++) {
      const id = generateSlug()
      if (!(await this.getRow(this.pool, id))) return id
    }
    throw new SceneInvalidError('Failed to generate a unique scene id')
  }
}
