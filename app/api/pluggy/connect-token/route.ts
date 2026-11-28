import { NextRequest, NextResponse } from 'next/server'
import { getConnectToken } from '@/lib/pluggy'
import { requireSession } from '@/lib/api-auth'

export async function POST(req: NextRequest) {
  const { session, error } = await requireSession()
  if (error) return error

  try {
    const clientUserId = (session!.user as { id: string }).id
    const token = await getConnectToken(clientUserId)
    return NextResponse.json({ accessToken: token })
  } catch {
    return NextResponse.json({ error: 'Erro ao gerar token de conexão' }, { status: 500 })
  }
}
