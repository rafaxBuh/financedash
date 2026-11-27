import { NextResponse } from 'next/server'
import { getDB } from '@/lib/db'
import { syncItem } from '@/lib/pluggy'
import { requireSession } from '@/lib/api-auth'
import { isRateLimited } from '@/lib/rate-limit'

export async function POST() {
  const { userId, error } = await requireSession()
  if (error) return error

  try {
    if (await isRateLimited('sync:' + userId, 5, 600_000)) {
      return NextResponse.json({ error: 'Muitas sincronizações. Aguarde alguns minutos.' }, { status: 429 })
    }
  } catch {
    return NextResponse.json({ error: 'Serviço temporariamente indisponível' }, { status: 503 })
  }

  try {
    const sql = getDB()
    const accounts = await sql`SELECT item_id AS "itemId" FROM connected_accounts WHERE user_id = ${userId}`

    if (accounts.length === 0) {
      return NextResponse.json({ imported: 0, message: 'Nenhuma conta conectada' })
    }

    let imported = 0
    for (const { itemId } of accounts) {
      imported += await syncItem(itemId as string, userId)
    }

    return NextResponse.json({ imported, message: `${imported} transações importadas` })
  } catch {
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
