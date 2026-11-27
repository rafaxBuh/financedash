import { type NextRequest, NextResponse } from 'next/server'
import { getDB, initDB } from '@/lib/db'
import { requireSession } from '@/lib/api-auth'
import { getPluggyClient, pluggyUserReference } from '@/lib/pluggy'
import { pluggyAccountSchema, safeId } from '@/lib/validate'

export async function GET() {
  const { userId, error } = await requireSession()
  if (error) return error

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
  const { userId, error } = await requireSession()
  if (error) return error

  try {
    await initDB()
    const sql = getDB()

    const body = await req.json().catch(() => null)
    if (!body) return NextResponse.json({ error: 'Corpo inválido' }, { status: 400 })

    const parsed = pluggyAccountSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 })
    }

    const { itemId } = parsed.data
    const item = await getPluggyClient().fetchItem(itemId).catch(() => null)
    if (!item || item.clientUserId !== pluggyUserReference(userId)) {
      return NextResponse.json({ error: 'Conta não encontrada' }, { status: 404 })
    }
    const institutionName = item.connector?.name ?? null
    const id = safeId()

    const rows = await sql`
      INSERT INTO connected_accounts (id, user_id, item_id, institution_name)
      VALUES (${id}, ${userId}, ${itemId}, ${institutionName ?? null})
      ON CONFLICT (item_id) DO UPDATE SET institution_name = EXCLUDED.institution_name
      WHERE connected_accounts.user_id = EXCLUDED.user_id
      RETURNING id, item_id AS "itemId", institution_name AS "institutionName", last_synced_at AS "lastSyncedAt"
    `
    if (!rows.length) return NextResponse.json({ error: 'Conta não encontrada' }, { status: 404 })
    return NextResponse.json(rows[0], { status: 201 })
  } catch {
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
