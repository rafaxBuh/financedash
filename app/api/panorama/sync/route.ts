import { NextRequest,NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireSession } from '@/lib/api-auth'
import { syncPanorama } from '@/lib/panorama-sync'
import { isRateLimited } from '@/lib/rate-limit'
const schema=z.object({profile:z.enum(['PF','PJ','unassigned']).default('unassigned'),days:z.union([z.literal(30),z.literal(60),z.literal(90)]).default(90)})
const running=new Set<string>()
export async function POST(request:NextRequest) {
  const {session,error}=await requireSession();if(error)return error
  if(request.headers.get('origin')!==new URL(process.env.NEXTAUTH_URL!).origin)return NextResponse.json({error:'Origem inválida'},{status:403})
  const userId=(session!.user as {id:string}).id
  if(running.has(userId))return NextResponse.json({error:'Uma importação já está em andamento.'},{status:409})
  if(isRateLimited(`panorama-sync:${userId}`,3,600000))return NextResponse.json({error:'Aguarde alguns minutos antes de importar novamente.'},{status:429})
  const parsed=schema.safeParse(await request.json().catch(()=>({})))
  if(!parsed.success)return NextResponse.json({error:'Selecione um perfil e período válidos.'},{status:400})
  running.add(userId)
  try {
    const result=await syncPanorama(userId,parsed.data.profile,parsed.data.days)
    revalidatePath('/');revalidatePath('/transacoes');revalidatePath('/contas')
    return NextResponse.json(result)
  } catch(error) {
    console.error('[panorama] import failed:',error instanceof Error?error.name:'UnknownError')
    return NextResponse.json({error:'A importação não foi concluída. Sua autorização foi preservada; tente novamente. Lançamentos já importados não serão duplicados.'},{status:502})
  } finally {running.delete(userId)}
}
