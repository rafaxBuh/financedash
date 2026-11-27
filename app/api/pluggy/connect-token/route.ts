import { NextResponse } from 'next/server'
import { getConnectToken } from '@/lib/pluggy'
import { isRateLimited } from '@/lib/rate-limit'
import { requireSession } from '@/lib/api-auth'

export async function POST() {
  const { userId, error } = await requireSession()
  if (error) return error

  try {
    if (await isRateLimited('pluggy-token:' + userId, 10, 900_000)) {
      return NextResponse.json({ error: 'Muitas tentativas' }, { status: 429 })
    }
  } catch {
    return NextResponse.json({ error: 'Serviço temporariamente indisponível' }, { status: 503 })
  }

  try {
    const token = await getConnectToken(userId)
    return NextResponse.json({ accessToken: token })
  } catch {
    return NextResponse.json({ error: 'Erro ao gerar token de conexão' }, { status: 500 })
  }
}
