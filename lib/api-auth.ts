import { getServerSession } from 'next-auth'
import { NextResponse } from 'next/server'
import { authOptions } from './auth'

export async function requireSession() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) {
    return { session: null, userId: null, error: NextResponse.json({ error: 'Não autorizado' }, { status: 401 }) }
  }
  return { session, userId: session.user.id, error: null }
}
