import { ArtworkServiceError, artworkService } from '@/lib/artwork-service'
import { artworkStoreFor } from '@/lib/artwork-store'
import { customerPrincipal } from '@/lib/decoratus-customer-auth'
import { artworkSpec } from '@/lib/maker-layout'
import { customerOperationsFor } from '@/lib/scene-store-server'
import { ARTWORK_ID, json, problem } from '../reply'

export const dynamic = 'force-dynamic'
type Params = { params: Promise<{ id: string }> }

/** The names of the customer's rooms that have this artwork on a wall. */
async function roomsUsing(customer: string, id: string) {
  const operations = await customerOperationsFor(customer)
  const rooms: string[] = []
  for (const { id: room, name } of await operations.listScenes({ limit: 1000 })) {
    const scene = await operations.loadStoredScene(room)
    if (scene && JSON.stringify(scene.graph).includes(`/api/designs/${id}/`)) rooms.push(name)
  }
  return rooms
}

/** Make the artwork. It never changes afterwards, so a room or an order using it stays as it was. */
export async function POST(request: Request, { params }: Params) {
  const { id } = await params
  const customer = customerPrincipal(request)
  if (!customer) return json({ error: 'Please sign in again.' }, 401)
  if (!ARTWORK_ID.test(id)) return json({ error: 'Not found.' }, 404)
  const spec = artworkSpec.safeParse(await request.json().catch(() => null))
  if (!spec.success)
    return json(
      {
        error:
          spec.error.issues.find((i) => i.code === 'custom')?.message ??
          'Check the sizes and try again.',
      },
      400,
    )
  try {
    const store = await artworkStoreFor(customer)
    const artwork = await store.get(id)
    if (artwork?.state !== 'uploading') return json({ error: 'Not found.' }, 404)
    await artworkService.make(customer, id, spec.data)
    const making = { ...artwork, state: 'making' as const, spec: spec.data }
    await store.put(making)
    return json(making)
  } catch (error) {
    return problem(error)
  }
}

export async function DELETE(request: Request, { params }: Params) {
  const { id } = await params
  const customer = customerPrincipal(request)
  if (!customer) return json({ error: 'Please sign in again.' }, 401)
  if (!ARTWORK_ID.test(id)) return json({ error: 'Not found.' }, 404)
  try {
    const store = await artworkStoreFor(customer)
    if (!(await store.get(id))) return json({ error: 'Not found.' }, 404)
    if (!new URL(request.url).searchParams.has('force')) {
      const rooms = await roomsUsing(customer, id)
      if (rooms.length) return json({ error: 'in_use', rooms }, 409)
    }
    await artworkService.remove(customer, id).catch((error) => {
      if (!(error instanceof ArtworkServiceError && error.status === 404)) throw error
    })
    await store.remove(id)
    return json({ deleted: true })
  } catch (error) {
    return problem(error)
  }
}
