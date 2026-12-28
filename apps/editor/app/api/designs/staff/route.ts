import { staffDesignsCookie } from '@/lib/design-access'
import { designStoreFor } from '@/lib/design-store'
import { staffGrant } from '@/lib/staff-grant'
import { json } from '../reply'

export const dynamic = 'force-dynamic'

/** Lets the back office see the designs of the customer whose room Cocoon has just opened for them. */
export async function POST(request: Request) {
  try {
    const grant = await staffGrant(request)
    if (typeof grant === 'number') return json({ error: 'forbidden' }, grant)
    const cookie = staffDesignsCookie(grant.workspace, process.env.PROPERTYOS_TEST_SSO_KEY ?? '')
    await (await designStoreFor(grant.workspace)).logAccess('open room', null)
    const reply = json({ ok: true })
    reply.headers.append('Set-Cookie', cookie)
    return reply
  } catch {
    return json({ error: 'unavailable' }, 503)
  }
}
