import { createHmac } from 'node:crypto'
import { PluggyClient } from 'pluggy-sdk'
import { getDB } from './db'
import { format, subMonths } from 'date-fns'

const CATEGORY_MAP: Record<string, string> = {
  'Food and Drink': 'Alimentação',
  'Restaurants': 'Alimentação',
  'Supermarkets': 'Alimentação',
  'Transport': 'Transporte',
  'Travel': 'Transporte',
  'Health': 'Saúde',
  'Entertainment': 'Lazer',
  'Housing': 'Moradia',
  'Education': 'Educação',
  'Shopping': 'Compras',
  'Salary': 'Salário',
  'Investment': 'Investimentos',
}

function mapCategory(pluggyCategory: string | null | undefined): string {
  if (pluggyCategory && Object.prototype.hasOwnProperty.call(CATEGORY_MAP, pluggyCategory)) return CATEGORY_MAP[pluggyCategory]
  return 'Outros'
}

export function pluggyUserReference(userId: string) {
  const secret = process.env.PLUGGY_USER_REFERENCE_SECRET
  if (!secret || secret.length < 32) throw new Error('PLUGGY_USER_REFERENCE_SECRET inválido')
  return 'fd1_' + createHmac('sha256', secret).update(userId).digest('hex')
}

export async function syncItem(itemId: string, userId: string, eventId: string | null = null) {
  const sql = getDB()
  const owned = await sql`
    SELECT id FROM connected_accounts WHERE item_id = ${itemId} AND user_id = ${userId}
    AND NOT EXISTS (SELECT 1 FROM pluggy_webhook_events WHERE event_id = ${eventId})
  `
  if (!owned.length) return 0

  const from = format(subMonths(new Date(), 6), 'yyyy-MM-dd')
  const to = format(new Date(), 'yyyy-MM-dd')
  const transactions = []
  for (const account of await getAccounts(itemId)) {
    for (const tx of await getTransactions(account.id, from, to)) {
      transactions.push({
        id: tx.id,
        description: tx.description,
        amount: Math.abs(tx.amount),
        type: tx.type === 'CREDIT' ? 'income' : 'expense',
        category: mapCategory(tx.category),
        date: format(new Date(tx.date), 'yyyy-MM-dd'),
      })
    }
  }

  // The event marker, account update and inserts commit together.
  const result = await sql`
    WITH owned AS (
      SELECT id, user_id FROM connected_accounts
      WHERE id = ${owned[0].id} AND item_id = ${itemId} AND user_id = ${userId}
      FOR UPDATE
    ), event AS (
      INSERT INTO pluggy_webhook_events (event_id)
      SELECT ${eventId}::text FROM owned WHERE ${eventId}::text IS NOT NULL
      ON CONFLICT DO NOTHING RETURNING event_id
    ), synced AS (
      UPDATE connected_accounts AS account SET last_synced_at = NOW()
      FROM owned WHERE account.id = owned.id AND account.user_id = owned.user_id
        AND (${eventId}::text IS NULL OR EXISTS (SELECT 1 FROM event))
      RETURNING account.user_id
    )
    INSERT INTO transactions (id, user_id, description, amount, type, category, date)
    SELECT 'pluggy_' || synced.user_id || '_' || tx.id, synced.user_id,
           tx.description, tx.amount, tx.type, tx.category, tx.date
    FROM synced CROSS JOIN jsonb_to_recordset(${JSON.stringify(transactions)}::jsonb)
      AS tx(id text, description text, amount numeric, type text, category text, date date)
    WHERE NOT EXISTS (
      SELECT 1 FROM transactions AS previous
      WHERE previous.id = 'pluggy_' || tx.id AND previous.user_id = synced.user_id
    )
    ON CONFLICT (id) DO NOTHING RETURNING id
  `
  return result.length
}

export function getPluggyClient(): PluggyClient {
  return new PluggyClient({
    clientId: process.env.PLUGGY_CLIENT_ID!,
    clientSecret: process.env.PLUGGY_CLIENT_SECRET!,
  })
}

export async function getConnectToken(userId: string): Promise<string> {
  const pluggy = getPluggyClient()
  const result = await pluggy.createConnectToken(undefined, { clientUserId: pluggyUserReference(userId) })
  return result.accessToken
}

export async function getAccounts(itemId: string) {
  const pluggy = getPluggyClient()
  const result = await pluggy.fetchAccounts(itemId)
  return result.results
}

export async function getTransactions(accountId: string, from: string, to: string) {
  const pluggy = getPluggyClient()
  const all = []
  let page = 1

  while (true) {
    const result = await pluggy.fetchTransactions(accountId, {
      from,
      to,
      pageSize: 100,
      page,
    })
    all.push(...result.results)
    if (result.results.length < 100) break
    page++
  }

  return all
}
