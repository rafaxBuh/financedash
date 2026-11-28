import { getDB, initDB } from '@/lib/db'
import { RecurringTransaction } from '@/lib/types'
import { processDueRecurring } from '@/lib/recurring'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { redirect } from 'next/navigation'
import RecorrentesClient from './RecorrentesClient'

export const dynamic = 'force-dynamic'

export default async function RecorrentesPage() {
  const session = await getServerSession(authOptions)
  if (!session?.user) redirect('/login')
  const userId = (session.user as { id: string }).id

  await initDB()
  await processDueRecurring(userId)
  const sql = getDB()

  const [recurRows, catRows] = await Promise.all([
    sql`
      SELECT id, description, amount, type, category, frequency,
             DATE_FORMAT(start_date, '%Y-%m-%d') AS "startDate",
             DATE_FORMAT(next_date, '%Y-%m-%d') AS "nextDate",
             DATE_FORMAT(end_date, '%Y-%m-%d') AS "endDate",
             active, created_at AS "createdAt"
      FROM recurring_transactions
      WHERE user_id = ${userId}
      ORDER BY created_at DESC
    `,
    sql`SELECT id, name, type FROM categories ORDER BY type, name`,
  ])

  const recurring: RecurringTransaction[] = recurRows.map((r) => ({
    ...r,
    amount: Number(r.amount),
  })) as RecurringTransaction[]

  const categories = catRows as unknown as { id: string; name: string; type: string }[]

  return <RecorrentesClient initialRecurring={recurring} initialCategories={categories} />
}
