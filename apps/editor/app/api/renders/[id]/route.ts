import { customerPrincipal } from '@/lib/decoratus-customer-auth'
import { renderService } from '@/lib/render-service'
import { RENDER_ID } from '@/lib/renders'
import { json, problem } from '../../designs/reply'

export const dynamic = 'force-dynamic'

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const customer = customerPrincipal(request)
  if (!customer) return json({ error: 'Please sign in again.' }, 401)
  if (!RENDER_ID.test(id)) return json({ error: 'Not found.' }, 404)
  try {
    await renderService.remove(customer, id)
    return json({ deleted: true })
  } catch (error) {
    return problem(error)
  }
}
