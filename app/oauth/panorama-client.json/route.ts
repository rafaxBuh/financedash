import { NextResponse } from 'next/server'
export const dynamic = 'force-dynamic'
export async function GET() {
  const origin = new URL(process.env.NEXTAUTH_URL || 'http://localhost:3000').origin
  return NextResponse.json({
    client_id: `${origin}/oauth/panorama-client.json`, client_name: 'FinanceDash', client_uri: origin,
    redirect_uris: [`${origin}/api/panorama/callback`], token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code','refresh_token'], response_types: ['code'],
    scope: 'openid profile email offline_access', application_type: 'web',
  }, {headers:{'Cache-Control':'public, max-age=300'}})
}
