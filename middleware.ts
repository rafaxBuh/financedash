import { NextRequest, NextResponse } from 'next/server'
import { getToken } from 'next-auth/jwt'

const publicPaths = new Set([
  '/login', '/cadastro', '/api/register', '/api/webhooks/pluggy',
  '/sw.js', '/manifest.webmanifest', '/favicon.ico',
])

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl
  const isApi = pathname.startsWith('/api/')
  if (isApi && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      !pathname.startsWith('/api/auth/') && pathname !== '/api/webhooks/pluggy') {
    const origin = req.headers.get('origin')
    const site = new URL(process.env.NEXTAUTH_URL ?? req.url).origin
    if (origin && origin !== site) return NextResponse.json({ error: 'Origem inválida' }, { status: 403 })
  }
  if (!publicPaths.has(pathname) && !pathname.startsWith('/api/auth/') && !pathname.startsWith('/icons/')) {
    const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET })
    if (!token?.sid) {
      if (isApi) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
      const login = new URL('/login', req.url)
      login.searchParams.set('callbackUrl', req.url)
      return NextResponse.redirect(login)
    }
  }

  if (isApi) {
    const response = NextResponse.next()
    response.headers.set('Cache-Control', 'private, no-store')
    return response
  }
  if (pathname === '/sw.js' || pathname === '/manifest.webmanifest' || pathname.startsWith('/icons/')) {
    return NextResponse.next()
  }

  const nonce = btoa(crypto.randomUUID())
  const development = process.env.NODE_ENV === 'development'
  const csp = [
    "default-src 'self'",
    "script-src 'self' 'nonce-" + nonce + "' https://cdn.pluggy.ai" + (development ? " 'unsafe-eval'" : ''),
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data: https://*.pluggy.ai",
    "connect-src 'self' https://*.pluggy.ai wss://*.pluggy.ai",
    "frame-src https://*.pluggy.ai",
    "worker-src 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ')
  const headers = new Headers(req.headers)
  headers.set('Content-Security-Policy', csp)
  const response = NextResponse.next({ request: { headers } })
  response.headers.set('Content-Security-Policy', csp)
  response.headers.set('Cache-Control', 'private, no-store')
  return response
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
