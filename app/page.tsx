import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { getDB } from '@/lib/db'
import { initFinanceDB } from '@/lib/finance-db'
import { todayKey, type FinanceTransaction, type FinanceRecurring, type Position } from '@/lib/finance'
import FinanceDashboard from '@/components/FinanceDashboard'
import { processDueRecurring } from '@/lib/recurring'
import { panoramaPositions } from '@/lib/panorama-sync'
export const dynamic = 'force-dynamic'
export default async function DashboardPage() {
  const session = await getServerSession(authOptions)
  if (!session?.user) redirect('/login')
  const userId = (session.user as { id: string }).id
  await initFinanceDB()
  await processDueRecurring()
  const sql = getDB()
  const [transactions, recurring, positions, bankPositions] = await Promise.all([
    sql`SELECT t.id, t.description, t.amount, t.type, t.category, DATE_FORMAT(t.date, '%Y-%m-%d') AS date,
      t.created_at AS "createdAt", COALESCE(p.profile, 'unassigned') AS profile
      FROM transactions t LEFT JOIN finance_profiles p ON p.record_id = t.id AND p.user_id = ${userId}
      WHERE t.user_id = ${userId} AND t.deleted = FALSE ORDER BY t.date DESC`,
    sql`SELECT r.id, r.description, r.amount, r.type, r.category, r.frequency, r.active,
      DATE_FORMAT(r.start_date, '%Y-%m-%d') AS "startDate", DATE_FORMAT(r.next_date, '%Y-%m-%d') AS "nextDate",
      DATE_FORMAT(r.end_date, '%Y-%m-%d') AS "endDate", r.created_at AS "createdAt", COALESCE(p.profile, 'unassigned') AS profile
      FROM recurring_transactions r LEFT JOIN finance_profiles p ON p.record_id = r.id AND p.user_id = ${userId}
      WHERE r.user_id = ${userId}`,
    sql`SELECT id, name, kind, profile, amount, credit_limit AS creditLimit, payment, remaining, payoff,
      DATE_FORMAT(due_date, '%Y-%m-%d') AS "dueDate", updated_at AS "updatedAt"
      FROM finance_positions WHERE user_id = ${userId} ORDER BY updated_at DESC`,
    panoramaPositions(userId),
  ])
  return <FinanceDashboard today={todayKey()}
    transactions={transactions.map(r => ({ ...r, amount: Number(r.amount) })) as FinanceTransaction[]}
    recurring={recurring.map(r => ({ ...r, amount: Number(r.amount) })) as FinanceRecurring[]}
    positions={[...positions.map(r => ({ ...r, amount: Number(r.amount), limit: Number(r.creditLimit), payment: Number(r.payment), remaining: Number(r.remaining), payoff: r.payoff === null ? null : Number(r.payoff) })) as Position[], ...bankPositions]} />
}
