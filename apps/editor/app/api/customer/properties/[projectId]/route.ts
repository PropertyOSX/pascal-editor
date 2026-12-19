import { z } from 'zod'
import { PROPERTY_ID, propertyName, typedDelete } from '@/lib/property-admin'
import { guardSceneApiRequest, sceneApiJson, sceneApiPreflight } from '@/lib/scene-api-security'
import { deleteSceneShare } from '@/lib/scene-sharing'
import { getSceneOperations } from '@/lib/scene-store-server'
import { deleteSceneThumbnail } from '@/lib/scene-thumbnails'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type RouteParams = { params: Promise<{ projectId: string }> }

export function OPTIONS(request: Request) {
  return sceneApiPreflight(request)
}

export async function PATCH(request: Request, { params }: RouteParams) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const { projectId } = await params
  const parsed = z.object({ name: propertyName }).safeParse(await request.json().catch(() => null))
  if (!PROPERTY_ID.test(projectId) || !parsed.success)
    return sceneApiJson(request, { error: 'invalid_request' }, { status: 400 })
  const operations = await getSceneOperations(request)
  if (!operations.canNameProjects)
    return sceneApiJson(request, { error: 'names_unavailable' }, { status: 501 })
  try {
    if (!(await operations.listScenes({ projectId, limit: 1 })).length)
      return sceneApiJson(request, { error: 'not_found' }, { status: 404 })
    await operations.setProjectName(projectId, parsed.data.name)
    return sceneApiJson(request, { name: parsed.data.name })
  } catch (error) {
    console.error('Renaming a property failed', error)
    return sceneApiJson(request, { error: 'internal_error' }, { status: 500 })
  }
}

/** Deletes every room of the property for good, including each room's saved versions. */
export async function DELETE(request: Request, { params }: RouteParams) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const { projectId } = await params
  if (
    !PROPERTY_ID.test(projectId) ||
    !typedDelete.safeParse(await request.json().catch(() => null)).success
  )
    return sceneApiJson(request, { error: 'confirmation_required' }, { status: 400 })
  const operations = await getSceneOperations(request)
  try {
    const rooms = await operations.listScenes({ projectId, limit: 1000 })
    if (!rooms.length) return sceneApiJson(request, { error: 'not_found' }, { status: 404 })
    let failed = 0
    for (const room of rooms) {
      try {
        await operations.deleteStoredScene(room.id)
        await deleteSceneThumbnail(room.id).catch(() => {})
        await deleteSceneShare(room.id).catch(() => {})
      } catch (error) {
        failed += 1
        console.error('Deleting a room of a property failed', error)
      }
    }
    if (failed) return sceneApiJson(request, { error: 'incomplete', failed }, { status: 500 })
    if (operations.canNameProjects) await operations.deleteProjectName(projectId)
    return sceneApiJson(request, { deleted: rooms.length })
  } catch (error) {
    console.error('Deleting a property failed', error)
    return sceneApiJson(request, { error: 'internal_error' }, { status: 500 })
  }
}
