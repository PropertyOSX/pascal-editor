// Single-owner staging only. Never use a browser-supplied identity or destination.
const backend = 'https://decoratus-web.backend.amplify.app/auth'
const cookieName = '__Host-amplifygen3.session_token'

export async function verifyStudioOwner(
  password: string,
  email: string,
  apikey: string,
  send: typeof fetch = fetch,
) {
  if (!password || !email || !apikey) return false
  const options = {
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
  } as const
  const login = await send(backend + '/sign-in/email', {
    ...options,
    method: 'POST',
    headers: { apikey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, rememberMe: false }),
  })
  if (!login.ok) {
    if (login.status >= 500 || login.status === 429) throw Error('Studio unavailable')
    return false
  }
  const cookie = login.headers
    .getSetCookie()
    .map((v) => v.split(';')[0])
    .find((v) => v?.startsWith(cookieName + '='))
  if (!cookie || cookie === cookieName + '=') return false
  const headers = { apikey, cookie }
  try {
    const current = await send(backend + '/get-session', { ...options, headers })
    if (!current.ok) return false
    const data = await current.json()
    return Boolean(
      data?.session?.userId &&
        data.session.userId === data.user?.id &&
        data.user.emailVerified === true &&
        typeof data.user.email === 'string' &&
        data.user.email.toLowerCase() === email.toLowerCase(),
    )
  } finally {
    // End only the transient session created for this check.
    await send(backend + '/sign-out', {
      ...options,
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: '{}',
    }).catch(() => {})
  }
}
