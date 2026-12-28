import { designReaders } from '@/lib/design-access'
import { designStoreFor } from '@/lib/design-store'
import { renderService } from '@/lib/render-service'
import { customerOperationsFor } from '@/lib/scene-store-server'
import { json, problem } from '../designs/reply'

export const dynamic = 'force-dynamic'

/** Every 3D room and photo this customer has made, newest first. */
export async function GET(request: Request) {
  const reader = designReaders(request)[0]
  if (!reader) return json({ error: 'Please sign in again.' }, 401)
  try {
    const [renders, operations] = await Promise.all([
      renderService.list(reader.workspace),
      customerOperationsFor(reader.workspace),
    ])
    const scenes = await operations.listScenes({ limit: 1000 })
    const names = new Map(scenes.map((scene) => [scene.id, scene.name]))
    if (reader.staff) await (await designStoreFor(reader.workspace)).logAccess('list renders', null)
    return json({
      renders: renders.map((render) => ({
        ...render,
        room: names.get(render.sceneId) ?? 'Deleted room',
      })),
    })
  } catch (error) {
    return problem(error)
  }
}
