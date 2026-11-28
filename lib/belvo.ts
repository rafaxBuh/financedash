import 'server-only'
import { z } from 'zod'
import { getDB } from './db'
import { initFinanceDB } from './finance-db'

const txSchema = z.object({ id: z.string().uuid(), description: z.string().nullable(), amount: z.number().finite(), type: z.enum(['INFLOW', 'OUTFLOW']).nullable(), value_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), currency: z.string().nullable(), status: z.string().nullable(), category: z.string().nullable() })
const pageSchema = z.object({ next: z.string().nullable(), results: z.array(txSchema) })
export function belvoConfigured(email: string) {
  return Boolean(process.env.BELVO_SECRET_ID && process.env.BELVO_SECRET_PASSWORD && process.env.BELVO_LINK_ID && process.env.BELVO_OWNER_EMAIL?.toLowerCase() === email.toLowerCase())
}
// Reads a pre-authorized server-configured link. The browser cannot claim another user's link.
export async function syncBelvo(userId: string, email: string) {
  if (!belvoConfigured(email)) throw new Error('Belvo não configurada para este usuário.')
  const link = z.string().uuid().parse(process.env.BELVO_LINK_ID)
  const base = process.env.BELVO_ENV === 'production' ? 'https://api.belvo.com' : 'https://sandbox.belvo.com'
  const auth = Buffer.from(`${process.env.BELVO_SECRET_ID}:${process.env.BELVO_SECRET_PASSWORD}`).toString('base64')
  const profile = z.enum(['PF', 'PJ', 'unassigned']).parse(process.env.BELVO_PROFILE || 'unassigned')
  await initFinanceDB()
  const sql = getDB()
  let imported = 0, skipped = 0, page = 1
  while (page <= 100) {
    const url = new URL('/api/transactions/', base)
    url.searchParams.set('link', link); url.searchParams.set('page', String(page)); url.searchParams.set('page_size', '100')
    const response = await fetch(url, { headers: { Authorization: `Basic ${auth}` }, cache: 'no-store', signal: AbortSignal.timeout(30000) })
    if (!response.ok) throw new Error(`Falha na Belvo (${response.status}).`)
    const result = pageSchema.parse(await response.json())
    for (const tx of result.results) {
      // Pending, unknown direction and non-BRL rows must not distort a realized BRL ledger.
      if (!tx.type || tx.currency !== 'BRL' || tx.status !== 'PROCESSED') { skipped++; continue }
      const id = `belvo_${userId}_${tx.id}`
      const rows = await sql`INSERT INTO transactions (id, user_id, description, amount, type, category, date)
        VALUES (${id}, ${userId}, ${tx.description || 'Movimentação Belvo'}, ${Math.abs(tx.amount)}, ${tx.type === 'INFLOW' ? 'income' : 'expense'}, ${tx.category || 'Outros'}, ${tx.value_date})
        ON DUPLICATE KEY UPDATE id = id`
      if (rows.affectedRows === 1) imported++
      await sql`INSERT INTO finance_profiles (user_id, record_id, profile) VALUES (${userId}, ${id}, ${profile}) ON DUPLICATE KEY UPDATE profile = profile`
    }
    if (!result.next) return { imported, skipped }
    page++
  }
  throw new Error('Limite de páginas atingido. A importação parcial pode ser retomada sem duplicar lançamentos.')
}
