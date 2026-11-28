'use server'
import { getServerSession } from 'next-auth'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { getDB } from '@/lib/db'
import { initFinanceDB } from '@/lib/finance-db'
async function user() {
  const session = await getServerSession(authOptions)
  if (!session?.user) throw new Error('Entre novamente para continuar.')
  await initFinanceDB()
  return (session.user as { id: string }).id
}
const positive = z.number().finite().min(0).max(999999999)
const positionSchema = z.object({
  name: z.string().trim().min(1).max(150), kind: z.enum(['account', 'card', 'loan', 'installment']),
  amount: z.number().finite().min(-999999999).max(999999999),
  limit: positive, payment: positive, remaining: z.number().int().min(0).max(1200), payoff: positive.nullable(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => { const d = new Date(v); return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v }).nullable(),
}).refine(p => p.kind === 'account' || p.amount >= 0, 'O compromisso deve ter valor positivo.')
export async function savePosition(data: z.infer<typeof positionSchema>) {
  const uid = await user()
  const p = positionSchema.parse(data)
  const sql = getDB()
  await sql`INSERT INTO finance_positions (id, user_id, name, kind, profile, amount, credit_limit, payment, remaining, payoff, due_date)
    VALUES (${crypto.randomUUID()}, ${uid}, ${p.name}, ${p.kind}, ${'unassigned'}, ${p.amount}, ${p.limit}, ${p.payment}, ${p.remaining}, ${p.payoff}, ${p.dueDate})`
  revalidatePath('/')
}
export async function removePosition(id: string) {
  const uid = await user()
  await getDB()`DELETE FROM finance_positions WHERE id = ${id} AND user_id = ${uid}`
  revalidatePath('/')
}
