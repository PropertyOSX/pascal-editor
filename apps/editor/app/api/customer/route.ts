import { customerPrincipal } from '@/lib/decoratus-customer-auth'
import { MAX_PROPERTIES, propertySummaries } from '@/lib/property-admin'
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
      { error: 'Check the room count (up to 10 per property) and measurements.' },
      { status: 400 },
    )
  try {
    const operations = await getSceneOperations(request)
    if (
      propertySummaries(await operations.listScenes({ limit: 1000 }), {}).length >= MAX_PROPERTIES
    )
      return sceneApiJson(
        request,
        {
          error: `You can keep up to ${MAX_PROPERTIES} properties. Delete a property to add a new one.`,
        },
        { status: 409 },
      )
    const projectId = await saveProperty(
      operations,
      parsed.data,
      customerPrincipal(request) ?? sessionPrincipal(request),
    )
    if (parsed.data.name && operations.canNameProjects)
      // The rooms are saved; a name that failed to store only leaves the default "Property N".
      await operations.setProjectName(projectId, parsed.data.name).catch((error) => {
        console.error('Naming the new property failed', error)
      })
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
