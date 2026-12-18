import { expect, test } from 'bun:test'
import { issueSession, resolveAuthMode, verifySession } from './self-host-auth'
import { verifyStudioOwner } from './studio-auth'

const email = 'owner@example.org'
const req = new Request('https://stage.example.org/customer')
const settings = {
  PASCAL_AUTH: 'decoratus',
  PASCAL_ADMIN_PASSWORD: 'a'.repeat(40),
  STUDIO_OWNER_EMAIL: email,
  AMPLIFY_BACKEND_PUBLISHABLE_KEY: 'fixture',
  PASCAL_PUBLIC_URL: 'https://stage.example.org',
}
test('staging requires complete settings and isolates the native one-hour session', () => {
  expect(resolveAuthMode(req, settings)).toBe('password')
  for (const key of Object.keys(settings).filter((k) => k !== 'PASCAL_AUTH')) {
    expect(resolveAuthMode(req, { ...settings, [key]: '' })).toBe('unconfigured')
  }
  const signed = issueSession(settings, 1000)
  expect(verifySession(signed, settings, 2000)).toBe(true)
  expect(verifySession(signed, settings, 3602000)).toBe(false)
  expect(
    verifySession(signed, { ...settings, STUDIO_OWNER_EMAIL: 'other@example.org' }, 2000),
  ).toBe(false)
  expect(verifySession(signed, { ...settings, PASCAL_AUTH: 'loopback' }, 2000)).toBe(false)
})
test('only a matching verified server session can sign in and the transient session ends', async () => {
  for (const [address, verified, id, expected] of [
    [email, true, '1', true],
    [email, false, '1', false],
    ['other@example.org', true, '1', false],
    [email, true, '2', false],
  ] as const) {
    const calls: string[] = []
    const send = async (url: string, init: RequestInit) => {
      calls.push(url)
      expect(init.redirect).toBe('error')
      if (url.endsWith('/sign-in/email'))
        return new Response('{}', {
          headers: {
            'Set-Cookie': '__Host-amplifygen3.session_token=test; Secure; HttpOnly; Path=/',
          },
        })
      expect(new Headers(init.headers).get('cookie')).toBe('__Host-amplifygen3.session_token=test')
      return Response.json({
        session: { userId: '1' },
        user: { id, email: address, emailVerified: verified },
      })
    }
    expect(await verifyStudioOwner('fixture', email, 'key', send as typeof fetch)).toBe(expected)
    expect(calls.map((url) => new URL(url).pathname)).toEqual([
      '/auth/sign-in/email',
      '/auth/get-session',
      '/auth/sign-out',
    ])
  }
})
test('a response body alone does not prove a session', async () => {
  expect(
    await verifyStudioOwner('fixture', email, 'key', (async () =>
      Response.json({ user: { email, emailVerified: true } })) as typeof fetch),
  ).toBe(false)
})

test('native login rejects another origin, binds the session and reopens the customer route', async () => {
  const { POST } = await import('../app/api/auth/login/route')
  const { gateRequest } = await import('../proxy')
  const previous = { ...process.env }
  const original = globalThis.fetch
  try {
    Object.assign(process.env, settings)
    const room = new Request('http://127.0.0.1:3003/customer')
    expect(gateRequest(room)?.headers.get('location')).toBe(
      'https://stage.example.org/login?next=%2Fcustomer',
    )
    const login = (origin: string) =>
      POST(
        new Request('http://127.0.0.1:3003/api/auth/login', {
          method: 'POST',
          headers: { origin },
          body: JSON.stringify({ password: 'fixture' }),
        }),
      )
    let requests = 0
    globalThis.fetch = (async (input: string) => {
      requests++
      if (input.endsWith('/sign-in/email'))
        return new Response('{}', {
          headers: { 'Set-Cookie': '__Host-amplifygen3.session_token=fixture; Secure; Path=/' },
        })
      return Response.json({
        session: { userId: 'abc' },
        user: { id: 'abc', email, emailVerified: true },
      })
    }) as typeof fetch
    expect((await login('https://other.example.org')).status).toBe(403)
    expect(requests).toBe(0)
    const response = await login(settings.PASCAL_PUBLIC_URL)
    expect(response.status).toBe(204)
    expect(requests).toBe(3)
    const cookie = response.headers.getSetCookie()[0]!
    expect(cookie).toContain('Secure')
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('Max-Age=3600')
    expect(
      gateRequest(new Request(room, { headers: { cookie: cookie.split(';')[0]! } })),
    ).toBeNull()
  } finally {
    globalThis.fetch = original
    for (const key of Object.keys(settings)) {
      if (previous[key] === undefined) delete process.env[key]
      else process.env[key] = previous[key]
    }
  }
})
