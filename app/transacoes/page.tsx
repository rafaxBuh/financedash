import { getDB, initDB } from '@/lib/db'
import { processDueRecurring } from '@/lib/recurring'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { redirect } from 'next/navigation'
import TransacoesClient from './TransacoesClient'
import { initPanoramaImport } from '@/lib/panorama-sync'
import { loadLedger } from '@/lib/ledger'
import { todayKey } from '@/lib/finance'

export const dynamic = 'force-dynamic'

export default async function TransacoesPage() {
  const session = await getServerSession(authOptions)
  if (!session?.user) redirect('/login')
  const userId = (session.user as { id: string }).id

  await initDB()
  await initPanoramaImport()
  await processDueRecurring(userId)
  const sql = getDB()

  const [txRows, catRows] = await Promise.all([
    loadLedger(userId),
    sql`SELECT id, name, type FROM categories WHERE name<>'Freelance' ORDER BY type, name`,
  ])

  const categories = catRows as unknown as { id: string; name: string; type: string }[]

  return <TransacoesClient initialTransactions={txRows} initialCategories={categories} today={todayKey()} />
}
