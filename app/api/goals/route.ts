import { NextRequest, NextResponse } from 'next/server'
import { getDB, initDB } from '@/lib/db'
import { requireSession } from '@/lib/api-auth'
import { goalSchema, safeId } from '@/lib/validate'

export async function GET() {
  const { session, error } = await requireSession()
  if (error) return error
  const userId = (session!.user as { id: string }).id

  try {
    await initDB()
    const sql = getDB()
    const rows = await sql`
      SELECT id, name, type, target_amount AS "targetAmount",
             category, DATE_FORMAT(deadline, '%Y-%m-%d') AS deadline,
             created_at AS "createdAt"
      FROM goals WHERE user_id = ${userId}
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

    const parsed = goalSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 })
    }

    const { name, type, target_amount, category, deadline } = parsed.data
    const id = safeId()

    const inserted = await sql`
      INSERT INTO goals (id, user_id, name, type, target_amount, category, deadline)
      VALUES (
        ${id}, ${userId}, ${name}, ${type}, ${target_amount},
        ${category ?? null}, ${deadline ?? null}
      )`
    const rows = inserted.affectedRows ? await sql`SELECT id, name, type,
                target_amount AS "targetAmount",
                category,
                DATE_FORMAT(deadline, '%Y-%m-%d') AS deadline,
                created_at AS "createdAt"
     FROM goals WHERE id = ${id}` : []
    return NextResponse.json(rows[0], { status: 201 })
  } catch {
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
