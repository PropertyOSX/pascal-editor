import { customerPrincipal } from '@/lib/decoratus-customer-auth'
import { countGraphNodes } from '@/lib/empty-graph-guard'
import { guardSceneApiRequest, sceneApiJson, sceneApiPreflight } from '@/lib/scene-api-security'
import { updateSharedSceneArtifacts } from '@/lib/scene-sharing'
import { getSceneOperations } from '@/lib/scene-store-server'
import { restoreInput, versionHistoryEnabled } from '@/lib/version-history'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type RouteParams = { params: Promise<{ id: string }> }

export function OPTIONS(request: Request) {
  return sceneApiPreflight(request)
}

/**
 * Brings an earlier version back by saving it as a new version on top, so what the room looked
 * like just before the restore stays in the history too.
 */
export async function POST(request: Request, { params }: RouteParams) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  if (!versionHistoryEnabled())
    return sceneApiJson(request, { error: 'history_disabled' }, { status: 404 })

  const parsed = restoreInput.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return sceneApiJson(request, { error: 'invalid_request' }, { status: 400 })

  const { id } = await params
  const operations = await getSceneOperations(request)
  if (!operations.canListRevisions)
    return sceneApiJson(request, { error: 'history_unavailable' }, { status: 501 })
  try {
    const existing = await operations.loadStoredScene(id)
    if (!existing) return sceneApiJson(request, { error: 'not_found' }, { status: 404 })
    const graph = await operations.loadRevision(id, parsed.data.version)
    if (!graph) return sceneApiJson(request, { error: 'version_not_found' }, { status: 404 })
    if (countGraphNodes(graph) === 0)
      return sceneApiJson(request, { error: 'empty_version' }, { status: 409 })
    const meta = await operations.saveScene({
      id,
      name: existing.name,
      projectId: existing.projectId,
      ownerId: existing.ownerId,
      graph,
      thumbnailUrl: existing.thumbnailUrl,
      expectedVersion: existing.version,
    })
    if (!customerPrincipal(request)) await updateSharedSceneArtifacts(id)
    return sceneApiJson(request, meta)
  } catch (error) {
    if ((error as { code?: string })?.code === 'version_conflict')
      return sceneApiJson(request, { error: 'version_conflict' }, { status: 409 })
    console.error('Restoring a saved version failed', error)
    return sceneApiJson(request, { error: 'internal_error' }, { status: 500 })
  }
}
