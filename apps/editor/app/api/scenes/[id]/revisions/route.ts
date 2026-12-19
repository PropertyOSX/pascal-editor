import { guardSceneApiRequest, sceneApiJson, sceneApiPreflight } from '@/lib/scene-api-security'
import { getSceneOperations } from '@/lib/scene-store-server'
import { versionHistoryEnabled } from '@/lib/version-history'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type RouteParams = { params: Promise<{ id: string }> }

export function OPTIONS(request: Request) {
  return sceneApiPreflight(request)
}

/** The room's saved versions, newest first, without their contents. */
export async function GET(request: Request, { params }: RouteParams) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  if (!versionHistoryEnabled())
    return sceneApiJson(request, { error: 'history_disabled' }, { status: 404 })

  const { id } = await params
  const operations = await getSceneOperations(request)
  if (!operations.canListRevisions)
    return sceneApiJson(request, { error: 'history_unavailable' }, { status: 501 })
  try {
    return sceneApiJson(request, { revisions: await operations.listRevisions(id) })
  } catch (error) {
    console.error('Listing saved versions failed', error)
    return sceneApiJson(request, { error: 'internal_error' }, { status: 500 })
  }
}
