import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export const DECORATUS_ORIGIN = 'https://decoratus.co.uk'
const configuredStudioOrigin = process.env.PROPERTYOS_STUDIO_ORIGIN?.trim()
export const STUDIO_ORIGIN = configuredStudioOrigin && /^https:\/\/[a-z0-9.-]+$/.test(configuredStudioOrigin)
  ? configuredStudioOrigin
  : 'https://propertyos-studio.amplify.app'
const TTL = 45

function mac(payload: string, key: string) {
  return createHmac('sha256', key).update('propertyos-customer-handoff-v1.' + payload).digest('base64url')
}

export function validKey(key: string | undefined): key is string {
  return typeof key === 'string' && /^[a-f0-9]{64}$/.test(key)
}

export function issueHandoff(subject: string, key: string, now = Math.floor(Date.now()/1000)) {
  if (!validKey(key) || !subject || subject.length > 200) throw Error('Invalid SSO configuration')
  const payload = Buffer.from(JSON.stringify({v:1, iss:DECORATUS_ORIGIN, aud:STUDIO_ORIGIN, sub:subject, iat:now, exp:now+TTL, nonce:randomBytes(16).toString('hex')})).toString('base64url')
  return payload + '.' + mac(payload,key)
}

export function verifyHandoff(ticket: string, key: string | undefined, now = Math.floor(Date.now()/1000)): string | null {
  if (!validKey(key) || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(ticket) || ticket.length > 2048) return null
  const [payload, signature] = ticket.split('.') as [string,string]
  const actual = Buffer.from(signature)
  const expected = Buffer.from(mac(payload,key))
  if (actual.length !== expected.length || !timingSafeEqual(actual,expected)) return null
  try {
    const claims = JSON.parse(Buffer.from(payload,'base64url').toString('utf8'))
    if (claims.v !== 1 || claims.iss !== DECORATUS_ORIGIN || claims.aud !== STUDIO_ORIGIN ||
      typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 200 ||
      !Number.isSafeInteger(claims.iat) || claims.iat > now || claims.exp !== claims.iat+TTL || claims.exp <= now ||
      typeof claims.nonce !== 'string' || !/^[a-f0-9]{32}$/.test(claims.nonce)) return null
    return claims.sub
  } catch { return null }
}
