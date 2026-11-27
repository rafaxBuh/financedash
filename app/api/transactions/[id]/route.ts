import { type NextRequest, NextResponse } from 'next/server'
import { getDB } from '@/lib/db'
import { requireSession } from '@/lib/api-auth'

export async function DELETE(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  const { userId, error } = await requireSession()
  if (error) return error

  try {
    const sql = getDB()
    const id = params.id?.trim()
    if (!id) return NextResponse.json({ error: 'ID inválido' }, { status: 400 })

    const rows = await sql`UPDATE transactions SET deleted = TRUE WHERE id = ${id} AND user_id = ${userId} RETURNING id`
    if (!rows.length) return NextResponse.json({ error: 'Registro não encontrado' }, { status: 404 })
    return NextResponse.json({ success: true })
  } catch {
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
