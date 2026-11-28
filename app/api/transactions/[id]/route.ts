import { NextRequest, NextResponse } from 'next/server'
import { getDB } from '@/lib/db'
import { requireSession } from '@/lib/api-auth'

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireSession()
  if (error) return error
  const userId = (session!.user as { id: string }).id

  try {
    const sql = getDB()
    const id = (await params).id?.trim()
    if (!id) return NextResponse.json({ error: 'ID inválido' }, { status: 400 })

    await sql`UPDATE transactions SET deleted = TRUE WHERE id = ${id} AND user_id = ${userId}`
    return NextResponse.json({ success: true })
  } catch {
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
