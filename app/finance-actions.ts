'use server'
import { getServerSession } from 'next-auth'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { getDB } from '@/lib/db'
import { initFinanceDB } from '@/lib/finance-db'
import { initPanoramaImport } from '@/lib/panorama-sync'
async function user() {
  const session = await getServerSession(authOptions)
  if (!session?.user) throw new Error('Entre novamente para continuar.')
  await initFinanceDB()
  return (session.user as { id: string }).id
}
const profileSchema = z.enum(['PF', 'PJ', 'unassigned'])
const positive = z.number().finite().min(0).max(999999999)
const positionSchema = z.object({
  name: z.string().trim().min(1).max(150), kind: z.enum(['account', 'card', 'loan', 'installment']),
  profile: profileSchema, amount: z.number().finite().min(-999999999).max(999999999),
  limit: positive, payment: positive, remaining: z.number().int().min(0).max(1200), payoff: positive.nullable(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => { const d = new Date(v); return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v }).nullable(),
}).refine(p => p.kind === 'account' || p.amount >= 0, 'O compromisso deve ter valor positivo.')
export async function savePosition(data: z.infer<typeof positionSchema>) {
  const uid = await user()
  const p = positionSchema.parse(data)
  const sql = getDB()
  await sql`INSERT INTO finance_positions (id, user_id, name, kind, profile, amount, credit_limit, payment, remaining, payoff, due_date)
    VALUES (${crypto.randomUUID()}, ${uid}, ${p.name}, ${p.kind}, ${p.profile}, ${p.amount}, ${p.limit}, ${p.payment}, ${p.remaining}, ${p.payoff}, ${p.dueDate})`
  revalidatePath('/')
}
export async function removePosition(id: string) {
  const uid = await user()
  await getDB()`DELETE FROM finance_positions WHERE id = ${id} AND user_id = ${uid}`
  revalidatePath('/')
}
export async function classifyRecord(id: string, value: string) {
  const uid = await user()
  const profile = profileSchema.parse(value)
  const sql = getDB()
  const owned = await sql`SELECT id FROM transactions WHERE id = ${id} AND user_id = ${uid} AND deleted = FALSE UNION ALL SELECT id FROM recurring_transactions WHERE id = ${id} AND user_id = ${uid}`
  if (!owned.length) throw new Error('Lançamento não encontrado.')
  await sql`INSERT INTO finance_profiles (user_id, record_id, profile) VALUES (${uid}, ${id}, ${profile}) ON DUPLICATE KEY UPDATE profile = VALUES(profile)`
  revalidatePath('/')
}
export async function classifyBankAccount(accountId:string,value:string) {
  const uid=await user()
  const profile=profileSchema.parse(value)
  await initPanoramaImport()
  const sql=getDB()
  const owned=await sql`SELECT a.account_id FROM panorama_accounts a JOIN panorama_imports i
    ON i.user_id=a.user_id AND i.snapshot_id=a.snapshot_id WHERE a.user_id=${uid} AND a.account_id=${accountId}`
  if(!owned.length)throw Error('Conta não encontrada.')
  await sql`INSERT INTO panorama_account_settings(user_id,account_id,profile) VALUES(${uid},${accountId},${profile})
    ON DUPLICATE KEY UPDATE profile=VALUES(profile)`
  revalidatePath('/');revalidatePath('/contas');revalidatePath('/transacoes')
}
