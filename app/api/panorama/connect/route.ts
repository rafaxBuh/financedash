import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/api-auth'
import { beginPanorama } from '@/lib/panorama'
import { isRateLimited } from '@/lib/rate-limit'
export async function POST(request: NextRequest) {
  const { session, error } = await requireSession()
  if (error) return error
  const origin = new URL(process.env.NEXTAUTH_URL!).origin
  if (request.headers.get('origin') !== origin) return NextResponse.json({ error: 'Origem inválida' }, { status: 403 })
  const userId = (session!.user as { id: string }).id
  if (isRateLimited(`panorama:${userId}`, 5, 600000)) return NextResponse.redirect(new URL('/contas?belvo=rate',origin),303)
  try {
    const { url, state } = await beginPanorama(userId)
    const response = NextResponse.redirect(url,303)
    response.cookies.set('panorama_oauth',state,{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax',path:'/api/panorama',maxAge:600})
    return response
  } catch (error) {
    console.error('[panorama] authorization start failed:', error instanceof Error ? error.name : 'UnknownError')
    return NextResponse.redirect(new URL('/contas?belvo=unavailable',origin),303)
  }
}
