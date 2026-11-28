import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/api-auth'
import { panoramaProvider } from '@/lib/panorama'
import { panoramaImportStatus } from '@/lib/panorama-sync'
export async function GET() {
  const {session,error} = await requireSession()
  if (error) return error
  try {
    const provider = await panoramaProvider((session!.user as {id:string}).id)
    const data=await panoramaImportStatus((session!.user as {id:string}).id)
    return NextResponse.json({connected:Boolean(provider.saved.tokens),provider:'Belvo Panorama',...data},{headers:{'Cache-Control':'no-store'}})
  } catch { return NextResponse.json({error:'Não foi possível consultar a conexão com a Belvo.'},{status:503}) }
}
export async function DELETE(request: NextRequest) {
  const {session,error} = await requireSession()
  if (error) return error
  if (request.headers.get('origin') !== new URL(process.env.NEXTAUTH_URL!).origin) return NextResponse.json({error:'Origem inválida'},{status:403})
  const provider = await panoramaProvider((session!.user as {id:string}).id)
  await provider.invalidateCredentials('all')
  return NextResponse.json({disconnected:true})
}
