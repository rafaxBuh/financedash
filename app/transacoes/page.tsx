import { getDB, initDB } from '@/lib/db'
import { Transaction } from '@/lib/types'
import { processDueRecurring } from '@/lib/recurring'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { redirect } from 'next/navigation'
import TransacoesClient from './TransacoesClient'
import { initPanoramaImport } from '@/lib/panorama-sync'

export const dynamic = 'force-dynamic'

export default async function TransacoesPage() {
  const session = await getServerSession(authOptions)
  if (!session?.user) redirect('/login')
  const userId = (session.user as { id: string }).id

  await initDB()
  await initPanoramaImport()
  await processDueRecurring()
  const sql = getDB()

  const [txRows, catRows] = await Promise.all([
    sql`
      SELECT t.id,t.description,t.amount,t.type,t.category,
             DATE_FORMAT(t.date, '%Y-%m-%d') AS date,t.created_at AS createdAt,
             d.account_id AS accountId,d.account_name AS accountName,
             d.automatic_category AS automaticCategory,d.category_override IS NOT NULL AS categoryEdited
      FROM transactions t LEFT JOIN panorama_transaction_details d ON d.transaction_id=t.id AND d.user_id=t.user_id
      WHERE t.deleted = FALSE AND t.user_id = ${userId}
      ORDER BY t.date DESC,t.created_at DESC
    `,
    sql`SELECT id, name, type FROM categories WHERE name<>'Freelance' ORDER BY type, name`,
  ])

  const transactions: Transaction[] = txRows.map((r) => ({
    ...r,
    category:r.category==='Freelance'?'Trabalho autônomo':r.category,
    amount: Number(r.amount),
    categoryEdited: Boolean(r.categoryEdited),
  })) as Transaction[]

  const categories = catRows as unknown as { id: string; name: string; type: string }[]

  return <TransacoesClient initialTransactions={transactions} initialCategories={categories} />
}
