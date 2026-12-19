import { PROPERTY_ID, typedDelete } from '@/lib/property-admin'
import { guardSceneApiRequest, sceneApiJson, sceneApiPreflight } from '@/lib/scene-api-security'
import { deleteSceneShare } from '@/lib/scene-sharing'
import { getSceneOperations } from '@/lib/scene-store-server'
import { deleteSceneThumbnail } from '@/lib/scene-thumbnails'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type RouteParams = { params: Promise<{ id: string }> }

export function OPTIONS(request: Request) {
  return sceneApiPreflight(request)
}

/** Deletes one room of a property for good, including its saved versions. */
export async function DELETE(request: Request, { params }: RouteParams) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const { id } = await params
  if (!typedDelete.safeParse(await request.json().catch(() => null)).success)
    return sceneApiJson(request, { error: 'confirmation_required' }, { status: 400 })
  const operations = await getSceneOperations(request)
  try {
    const room = await operations.loadStoredScene(id)
    if (!room?.projectId || !PROPERTY_ID.test(room.projectId))
      return sceneApiJson(request, { error: 'not_found' }, { status: 404 })
    await operations.deleteStoredScene(id)
    await deleteSceneThumbnail(id).catch(() => {})
    await deleteSceneShare(id).catch(() => {})
    if (
      operations.canNameProjects &&
      !(await operations.listScenes({ projectId: room.projectId, limit: 1 })).length
    )
      await operations.deleteProjectName(room.projectId)
    return sceneApiJson(request, { deleted: 1 })
  } catch (error) {
    console.error('Deleting a room failed', error)
    return sceneApiJson(request, { error: 'internal_error' }, { status: 500 })
  }
}
