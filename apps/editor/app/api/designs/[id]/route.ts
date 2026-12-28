import { customerPrincipal } from '@/lib/decoratus-customer-auth'
import { DesignServiceError, designService } from '@/lib/design-service'
import { designStoreFor } from '@/lib/design-store'
import { designSpec } from '@/lib/maker-layout'
import { customerOperationsFor } from '@/lib/scene-store-server'
import { DESIGN_ID, json, problem } from '../reply'

export const dynamic = 'force-dynamic'
type Params = { params: Promise<{ id: string }> }

/** The names of the customer's rooms that have this design on a wall. */
async function roomsUsing(customer: string, id: string) {
  const operations = await customerOperationsFor(customer)
  const rooms: string[] = []
  for (const { id: room, name } of await operations.listScenes({ limit: 1000 })) {
    const scene = await operations.loadStoredScene(room)
    if (scene && JSON.stringify(scene.graph).includes(`/api/designs/${id}/`)) rooms.push(name)
  }
  return rooms
}

/** Make the design. It never changes afterwards, so a room or an order using it stays as it was. */
export async function POST(request: Request, { params }: Params) {
  const { id } = await params
  const customer = customerPrincipal(request)
  if (!customer) return json({ error: 'Please sign in again.' }, 401)
  if (!DESIGN_ID.test(id)) return json({ error: 'Not found.' }, 404)
  const spec = designSpec.safeParse(await request.json().catch(() => null))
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
    const store = await designStoreFor(customer)
    const design = await store.get(id)
    if (design?.state !== 'uploading') return json({ error: 'Not found.' }, 404)
    await designService.make(customer, id, spec.data)
    const making = { ...design, state: 'making' as const, spec: spec.data }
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
  if (!DESIGN_ID.test(id)) return json({ error: 'Not found.' }, 404)
  try {
    const store = await designStoreFor(customer)
    if (!(await store.get(id))) return json({ error: 'Not found.' }, 404)
    if (!new URL(request.url).searchParams.has('force')) {
      const rooms = await roomsUsing(customer, id)
      if (rooms.length) return json({ error: 'in_use', rooms }, 409)
    }
    await designService.remove(customer, id).catch((error) => {
      if (!(error instanceof DesignServiceError && error.status === 404)) throw error
    })
    await store.remove(id)
    return json({ deleted: true })
  } catch (error) {
    return problem(error)
  }
}
