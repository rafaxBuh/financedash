import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/api-auth'
import { completePanorama, panoramaProvider, validPanoramaState } from '@/lib/panorama'
export async function GET(request: NextRequest) {
  const { session, error } = await requireSession()
  if (error) return error
  const origin = new URL(process.env.NEXTAUTH_URL!).origin
  let status = 'failed'
  try {
    const provider = await panoramaProvider((session!.user as {id:string}).id)
    const params = request.nextUrl.searchParams, code = params.get('code'), issuer = params.get('iss')
    if (params.has('error')) status = 'cancelled'
    else if (!provider.saved.tokens && provider.saved.started && Date.now() - provider.saved.started > 10 * 60 * 1000) status = 'expired'
    else if (code && (!issuer || issuer.replace(/\/$/,'') === 'https://auth.panorama.belvo.com') && validPanoramaState(provider.saved.nonce,params.get('state'),request.cookies.get('panorama_oauth')?.value,provider.saved.started)) {
      await completePanorama(provider,code); status = 'connected'
    }
  } catch (error) { console.error('[panorama] authorization callback failed:',error instanceof Error ? error.name : 'UnknownError') }
  const response = NextResponse.redirect(new URL(`/contas?belvo=${status}`,origin),303)
  response.cookies.set('panorama_oauth','',{path:'/api/panorama',maxAge:0})
  return response
}
