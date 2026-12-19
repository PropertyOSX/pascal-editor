import { customerPrincipal } from '@/lib/decoratus-customer-auth'
import { resetRoomGraph } from '@/lib/room-reset'
import { guardSceneApiRequest, sceneApiJson, sceneApiPreflight } from '@/lib/scene-api-security'
import { updateSharedSceneArtifacts } from '@/lib/scene-sharing'
import { getSceneOperations } from '@/lib/scene-store-server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type RouteParams = { params: Promise<{ id: string }> }

export function OPTIONS(request: Request) {
  return sceneApiPreflight(request)
}

/**
 * Empties the room back to bare walls, doors and windows, saved as a new version so the room
 * as it was stays in its version history.
 */
export async function POST(request: Request, { params }: RouteParams) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const { id } = await params
  const operations = await getSceneOperations(request)
  try {
    const existing = await operations.loadStoredScene(id)
    if (!existing) return sceneApiJson(request, { error: 'not_found' }, { status: 404 })
    const meta = await operations.saveScene({
      id,
      name: existing.name,
      projectId: existing.projectId,
      ownerId: existing.ownerId,
      graph: resetRoomGraph(existing.graph as Parameters<typeof resetRoomGraph>[0]),
      thumbnailUrl: existing.thumbnailUrl,
      expectedVersion: existing.version,
    })
    if (!customerPrincipal(request)) await updateSharedSceneArtifacts(id)
    return sceneApiJson(request, meta)
  } catch (error) {
    if ((error as { code?: string })?.code === 'version_conflict')
      return sceneApiJson(request, { error: 'version_conflict' }, { status: 409 })
    console.error('Resetting a room failed', error)
    return sceneApiJson(request, { error: 'internal_error' }, { status: 500 })
  }
}
