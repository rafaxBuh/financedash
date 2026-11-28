import { NextResponse } from 'next/server'
import { requireSession } from '@/lib/api-auth'
import { panoramaTools } from '@/lib/panorama'
export async function GET() {
  const {session,error} = await requireSession()
  if (error) return error
  try { return NextResponse.json({tools:await panoramaTools((session!.user as {id:string}).id)},{headers:{'Cache-Control':'no-store'}}) }
  catch { return NextResponse.json({error:'Autorize ou reconecte a Belvo para consultar os recursos disponíveis.'},{status:502}) }
}
