import { type NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireSession } from '@/lib/api-auth'
import { getDB } from '@/lib/db'

export async function GET() {
  const { userId, session, error } = await requireSession()
  if (error) return error

  const rows = await getDB()`
    SELECT id, expires_at AS "expiresAt", id = ${session.sessionId} AS current
    FROM auth_sessions WHERE user_id = ${userId} AND expires_at > NOW()
    ORDER BY expires_at DESC
  `
  return NextResponse.json(rows, { headers: { 'Cache-Control': 'private, no-store' } })
}

export async function DELETE(req: NextRequest) {
  const { userId, error } = await requireSession()
  if (error) return error

  const body = await req.json().catch(() => null)
  const parsed = z.object({ id: z.uuid() }).safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: 'ID inválido' }, { status: 400 })

  const rows = await getDB()`
    DELETE FROM auth_sessions WHERE id = ${parsed.data.id} AND user_id = ${userId} RETURNING id
  `
  if (!rows.length) return NextResponse.json({ error: 'Sessão não encontrada' }, { status: 404 })
  return NextResponse.json({ success: true })
}
