import { NextRequest, NextResponse } from 'next/server'
import { getDB, initDB } from '@/lib/db'
import { requireSession } from '@/lib/api-auth'
import { pluggyAccountSchema, safeId } from '@/lib/validate'
import { getPluggyClient } from '@/lib/pluggy'

export async function GET() {
  const { session, error } = await requireSession()
  if (error) return error
  const userId = (session!.user as { id: string }).id

  try {
    await initDB()
    const sql = getDB()
    const rows = await sql`
      SELECT id, item_id AS "itemId", institution_name AS "institutionName",
             last_synced_at AS "lastSyncedAt", created_at AS "createdAt"
      FROM connected_accounts WHERE user_id = ${userId}
      ORDER BY created_at DESC
    `
    return NextResponse.json(rows)
  } catch {
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireSession()
  if (error) return error
  const userId = (session!.user as { id: string }).id

  try {
    await initDB()
    const sql = getDB()

    const body = await req.json().catch(() => null)
    if (!body) return NextResponse.json({ error: 'Corpo inválido' }, { status: 400 })

    const parsed = pluggyAccountSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 })
    }

    const { itemId, institutionName } = parsed.data
    const item = await getPluggyClient().fetchItem(itemId)
    if (item.clientUserId !== userId) return NextResponse.json({ error: 'Conexão não pertence a este usuário' }, { status: 403 })
    const id = safeId()

    await sql`
      INSERT INTO connected_accounts (id, user_id, item_id, institution_name)
      VALUES (${id}, ${userId}, ${itemId}, ${institutionName ?? null})
      ON DUPLICATE KEY UPDATE institution_name = VALUES(institution_name)`
    const rows = await sql`SELECT id, item_id AS "itemId", institution_name AS "institutionName", last_synced_at AS "lastSyncedAt"
     FROM connected_accounts WHERE item_id = ${itemId} AND user_id = ${userId}`
    return NextResponse.json(rows[0], { status: 201 })
  } catch {
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
