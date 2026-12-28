import { PROPERTY_ID } from './property-admin'

/** The customer room a Cocoon staff grant opens, or the status to refuse with. */
export async function staffGrant(
  request: Request,
): Promise<{ workspace: string; property: string; room: string } | 403 | 503> {
  const origin = process.env.COCOON_ADMIN_ORIGIN
  const secret = process.env.COCOON_STUDIO_KEY
  const header = request.headers.get('authorization')
  if (
    !secret ||
    secret.length < 32 ||
    !origin?.startsWith('https://') ||
    !header?.startsWith('Room ')
  )
    return 403
  if (new URL(origin).origin !== origin) return 403
  const result = await fetch(`${origin}/api/admin/crm/rooms`, {
    method: 'POST',
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: header.slice(5) }),
  })
  if (!result.ok) return result.status === 403 ? 403 : 503
  const { workspace, property, room } = await result.json()
  if (
    typeof workspace !== 'string' ||
    !PROPERTY_ID.test(property) ||
    !/^[a-z0-9-]{1,64}$/.test(room)
  )
    return 403
  return { workspace, property, room }
}
