import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { revalidatePath } from 'next/cache'
import { authOptions } from '@/lib/auth'
import { belvoConfigured, syncBelvo } from '@/lib/belvo'
import { isRateLimited } from '@/lib/rate-limit'
export async function POST() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  if (!belvoConfigured(session.user.email)) return NextResponse.json({ error: 'Configure as credenciais Belvo e um link autorizado no servidor para este usuário.' }, { status: 503 })
  const userId = (session.user as { id: string }).id
  if (isRateLimited(`belvo:${userId}`, 3, 600000)) return NextResponse.json({ error: 'Aguarde alguns minutos antes de sincronizar novamente.' }, { status: 429 })
  try { const result = await syncBelvo(userId, session.user.email); revalidatePath('/'); revalidatePath('/transacoes'); return NextResponse.json(result) }
  catch { return NextResponse.json({ error: 'Não foi possível concluir a importação. Verifique credenciais, consentimento e disponibilidade dos dados na Belvo. Você pode tentar novamente sem duplicar lançamentos.' }, { status: 502 }) }
}
