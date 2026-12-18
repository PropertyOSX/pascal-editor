import { customerPrincipal } from '@/lib/decoratus-customer-auth'
import { propertyInput } from '@/lib/property-rooms'
import { saveProperty } from '@/lib/property-scenes'
import { guardSceneApiRequest, sceneApiJson } from '@/lib/scene-api-security'
import { getSceneOperations } from '@/lib/scene-store-server'
import { sessionPrincipal } from '@/lib/self-host-auth'

export async function POST(request: Request) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const parsed = propertyInput.safeParse(await request.json().catch(() => null))
  if (!parsed.success)
    return sceneApiJson(
      request,
      { error: 'Check the room count and measurements.' },
      { status: 400 },
    )
  try {
    const projectId = await saveProperty(
      await getSceneOperations(request),
      parsed.data,
      customerPrincipal(request) ?? sessionPrincipal(request),
    )
    return sceneApiJson(request, { projectId }, { status: 201 })
  } catch (error) {
    console.error('Room creation failed', error)
    return sceneApiJson(
      request,
      { error: 'Unable to create the property. Check room measurements and storage.' },
      { status: 422 },
    )
  }
}
