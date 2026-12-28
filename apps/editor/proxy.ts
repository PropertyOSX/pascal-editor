import { type NextRequest, NextResponse } from 'next/server'
import {
  customerCookie,
  customerPathAllowed,
  customerPrincipal,
  renewedCustomerSession,
} from '@/lib/decoratus-customer-auth'
import { resolveAuthMode, sessionPrincipal } from '@/lib/self-host-auth'
import { PASCAL_LOCALE_HEADER, resolveUiLocale } from '@/lib/ui-locale'

/**
 * Self-host gate. Pages redirect to `/login` (or `/setup` when nothing is
 * configured); API routes answer JSON. The scene API is left to its own guard,
 * which also accepts the agents' bearer token.
 */
const OPEN_PATHS = new Set([
  '/login',
  '/setup',
  '/api/health',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/decoratus-customer',
])
const OPEN_PREFIXES = ['/embed/']
const SELF_GUARDED_API_PREFIXES = ['/api/scenes', '/api/artifacts', '/api/designs', '/api/renders']

export function proxy(request: NextRequest) {
  const gated = gateRequest(request)
  if (gated) return gated

  const headers = new Headers(request.headers)
  headers.set(PASCAL_LOCALE_HEADER, resolveUiLocale(request.nextUrl.searchParams.get('lang')))
  const response = NextResponse.next({ request: { headers } })
  const renewed = renewedCustomerSession(request)
  if (renewed) response.headers.append('Set-Cookie', customerCookie(renewed))
  return response
}

export function gateRequest(request: Request): NextResponse | null {
  const url = new URL(request.url)
  const { pathname } = url
  if (pathname === '/api/auth/logout' || pathname === '/api/auth/decoratus-customer') return null
  // Empty shell and independently authenticated room handler. Neither uses customer cookies.
  if (pathname === '/staff-room' || pathname === '/api/staff-room') return null
  if (customerPrincipal(request)) {
    if (customerPathAllowed(pathname, request.method)) return null
    if (pathname.startsWith('/api/'))
      return NextResponse.json({ error: 'customer_route_forbidden' }, { status: 403 })
    return NextResponse.redirect(new URL('/customer', request.url))
  }
  if (OPEN_PATHS.has(pathname) || OPEN_PREFIXES.some((prefix) => pathname.startsWith(prefix)))
    return null
  if (SELF_GUARDED_API_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return null

  const mode = resolveAuthMode(request)
  if (mode === 'open') return null

  const isApi = pathname.startsWith('/api/')
  if (mode === 'unconfigured') {
    if (isApi) {
      return NextResponse.json({ error: 'self_host_unconfigured' }, { status: 503 })
    }
    return NextResponse.redirect(new URL('/setup', request.url))
  }

  if (sessionPrincipal(request)) return null
  if (isApi) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  if (
    process.env.PROPERTYOS_TEST_SSO_KEY &&
    (pathname === '/' || pathname === '/customer' || pathname.startsWith('/customer/'))
  ) {
    return NextResponse.redirect('https://decoratus.co.uk/studio/')
  }
  const login = new URL(
    '/login',
    process.env.PASCAL_AUTH === 'decoratus' ? process.env.PASCAL_PUBLIC_URL : request.url,
  )
  if (pathname !== '/') login.searchParams.set('next', `${pathname}${url.search}`)
  return NextResponse.redirect(login)
}

export const config = {
  // Everything except Next's own assets and the files served from `public/`
  // and the `app/icon.png` and `app/apple-icon.png` tab icons, listed by location. Exclude assets by where they
  // live, never by a file extension, since dynamic route segments accept dots.
  // Keep this in sync with the folders in `public/`.
  matcher: [
    '/((?!_next/|icon\\.png$|apple-icon\\.png$|(?:audios|demos|fonts|hdri|icons|items|material|material-preview)/|[^/]+\\.svg$).*)',
  ],
}
