import { customerPrincipal } from '@/lib/decoratus-customer-auth'
import { MAX_ROOMS_PER_PROPERTY, PROPERTY_ID } from '@/lib/property-admin'
import { newRoom } from '@/lib/property-rooms'
import { saveRoom } from '@/lib/property-scenes'
import { guardSceneApiRequest, sceneApiJson, sceneApiPreflight } from '@/lib/scene-api-security'
import { getSceneOperations } from '@/lib/scene-store-server'
import { sessionPrincipal } from '@/lib/self-host-auth'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type RouteParams = { params: Promise<{ projectId: string }> }

export function OPTIONS(request: Request) {
  return sceneApiPreflight(request)
}

/** Adds a room to a property the customer already has. */
export async function POST(request: Request, { params }: RouteParams) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const { projectId } = await params
  const parsed = newRoom.safeParse(await request.json().catch(() => null))
  if (!PROPERTY_ID.test(projectId) || !parsed.success)
    return sceneApiJson(request, { error: 'invalid_request' }, { status: 400 })
  const operations = await getSceneOperations(request)
  const rooms = await operations.listScenes({ projectId, limit: 1000 })
  if (!rooms.length) return sceneApiJson(request, { error: 'not_found' }, { status: 404 })
  if (rooms.length >= MAX_ROOMS_PER_PROPERTY)
    return sceneApiJson(request, { error: 'room_limit' }, { status: 409 })
  try {
    const { id } = await saveRoom(
      operations,
      parsed.data,
      projectId,
      rooms.length + 1,
      customerPrincipal(request) ?? sessionPrincipal(request),
    )
    return sceneApiJson(request, { id, projectId }, { status: 201 })
  } catch (error) {
    console.error('Adding a room to a property failed', error)
    return sceneApiJson(request, { error: 'room_failed' }, { status: 422 })
  }
}
