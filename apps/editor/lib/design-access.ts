import { createHmac, timingSafeEqual } from 'node:crypto'
import { customerPrincipal } from './decoratus-customer-auth'
import { validKey } from './decoratus-handoff'

// Who may see a customer's designs and finished 3D rooms: that customer, and the back office for as long as they have the
// customer's room open. Pictures on walls load as plain images, which cannot carry the staff grant, so
// opening a room leaves a short-lived cookie that works for that one customer's work and nothing else.

export const STAFF_DESIGNS_COOKIE = 'propertyos_staff_designs'
export const STAFF_DESIGNS_TTL = 3600

const mac = (payload: string, key: string) =>
  createHmac('sha256', key).update(`propertyos-staff-designs-v1.${payload}`).digest('base64url')

export function staffDesignsCookie(
  workspace: string,
  key: string,
  now = Math.floor(Date.now() / 1000),
) {
  if (!validKey(key) || !/^[a-f0-9]{64}$/.test(workspace)) throw Error('Invalid staff access')
  const payload = `${workspace}.${now + STAFF_DESIGNS_TTL}`
  return `${STAFF_DESIGNS_COOKIE}=${payload}.${mac(payload, key)}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${STAFF_DESIGNS_TTL}`
}

export function staffDesignsWorkspace(
  request: Request,
  env = process.env,
  now = Math.floor(Date.now() / 1000),
): string | null {
  const key = env.PROPERTYOS_TEST_SSO_KEY
  if (!validKey(key)) return null
  const found = (request.headers.get('cookie') || '')
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${STAFF_DESIGNS_COOKIE}=`))
  if (found.length !== 1) return null
  const match = /^([a-f0-9]{64})\.(\d{1,12})\.([A-Za-z0-9_-]{43})$/.exec(
    found[0]!.slice(STAFF_DESIGNS_COOKIE.length + 1),
  )
  if (!match || Number(match[2]) <= now || Number(match[2]) > now + STAFF_DESIGNS_TTL) return null
  const expected = Buffer.from(mac(`${match[1]}.${match[2]}`, key))
  const actual = Buffer.from(match[3]!)
  return actual.length === expected.length && timingSafeEqual(actual, expected) ? match[1]! : null
}

/** Whose designs this request may read, in the order to look; `?staff=1` asks as the back office only. */
export function designReaders(request: Request): { workspace: string; staff: boolean }[] {
  const staff = staffDesignsWorkspace(request)
  const own = new URL(request.url).searchParams.has('staff') ? null : customerPrincipal(request)
  return [
    ...(own ? [{ workspace: own, staff: false }] : []),
    ...(staff && staff !== own ? [{ workspace: staff, staff: true }] : []),
  ]
}
