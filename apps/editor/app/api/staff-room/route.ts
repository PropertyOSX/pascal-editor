import { timingSafeEqual } from 'node:crypto'
import { countGraphNodes, isEmptyGraphOverwrite } from '@/lib/empty-graph-guard'
import { apiGraphSchema } from '@/lib/graph-schema'
import { PROPERTY_ID, propertySummaries } from '@/lib/property-admin'
import { roomInfo } from '@/lib/property-rooms'
import { customerOperationsFor } from '@/lib/scene-store-server'
import { GET as catalogue } from '../studio-catalogue/route'

export const dynamic = 'force-dynamic'
const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
const denied = () => json({ error: 'forbidden' }, 403)
const conflict = () => json({ error: 'version_conflict' }, 409)
const unavailable = () => json({ error: 'room_unavailable' }, 503)

export async function POST(request: Request) {
  const secret = process.env.COCOON_STUDIO_KEY
  if (!secret || secret.length < 32) return denied()
  const expected = Buffer.from('Bearer ' + secret)
  const header = Buffer.from(request.headers.get('authorization') || '')
  if (header.length !== expected.length || !timingSafeEqual(header, expected)) return denied()
  try {
    const { workspace, properties } = await request.json()
    if (!Array.isArray(properties) || typeof workspace !== 'string') return denied()
    const ops = await customerOperationsFor(workspace)
    const scenes = await ops.listScenes({ limit: 1000 })
    const names = ops.canNameProjects ? await ops.listProjectNames() : {}
    return json(propertySummaries(scenes, names)
      .filter(p => properties.includes(p.id))
      .map(({ id, name }) => ({
        id, name,
        rooms: scenes.filter(s => s.projectId === id)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
          .map(s => ({ id: s.id, name: s.name })),
      })))
  } catch { return unavailable() }
}

function dimensions(graph: { nodes: Record<string, unknown>, rootNodeIds: readonly string[] }) {
  const site = graph.nodes[graph.rootNodeIds[0]!] as { metadata?: { propertyRoom?: unknown } } | undefined
  return roomInfo.safeParse(site?.metadata?.propertyRoom)
}

async function handle(request: Request) {
  const origin = process.env.COCOON_ADMIN_ORIGIN
  const secret = process.env.COCOON_STUDIO_KEY
  const header = request.headers.get('authorization')
  if (!secret || secret.length < 32 || !origin?.startsWith('https://') || !header?.startsWith('Room ')) return denied()
  try {
    if (new URL(origin).origin !== origin) return denied()
    const result = await fetch(origin + '/api/admin/crm/rooms', {
      method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(12000),
      headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: header.slice(5) }),
    })
    if (!result.ok) return result.status === 403 ? denied() : unavailable()
    const { workspace, property, room } = await result.json()
    if (typeof workspace !== 'string' || !PROPERTY_ID.test(property) || !/^[a-z0-9-]{1,64}$/.test(room)) return denied()
    if (request.method === 'GET' && new URL(request.url).searchParams.has('catalogue')) return catalogue()
    const ops = await customerOperationsFor(workspace)
    const scene = await ops.loadStoredScene(room)
    if (!scene || scene.id !== room || scene.projectId !== property) return denied()
    const { graph, ...meta } = scene
    const size = dimensions(graph)
    if (!size.success) return denied()
    if (request.method === 'GET') return json({ initialScene: graph, meta, room: size.data })
    if (request.headers.get('if-match') !== String(scene.version)) return conflict()
    const parsed = apiGraphSchema.safeParse((await request.json())?.graph)
    if (!parsed.success) return json({ error: 'invalid_graph' }, 400)
    if (isEmptyGraphOverwrite(countGraphNodes(parsed.data), scene.nodeCount))
      return json({ error: 'empty_graph_rejected' }, 409)
    const next = dimensions(parsed.data)
    if (!next.success || next.data.number !== size.data.number) return json({ error: 'invalid_room' }, 400)
    return json(await ops.saveScene({
      id: scene.id, name: scene.name, ownerId: scene.ownerId, projectId: scene.projectId,
      thumbnailUrl: scene.thumbnailUrl, expectedVersion: scene.version, graph: parsed.data as never,
    }))
  } catch (error) {
    return (error as { code?: string })?.code === 'version_conflict' ? conflict() : unavailable()
  }
}

export async function GET(request: Request) { return handle(request) }
export async function PUT(request: Request) { return handle(request) }
