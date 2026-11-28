'use server'
import { getServerSession } from 'next-auth'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { getDB } from '@/lib/db'
import { initFinanceDB } from '@/lib/finance-db'
import { financingSchema,type FinancingInput } from '@/lib/financing'
import type { Position } from '@/lib/finance'
async function user() {
  const session = await getServerSession(authOptions)
  const userId=(session?.user as {id?:unknown}|undefined)?.id
  if (typeof userId!=='string' || !userId.trim()) throw new Error('Entre novamente para continuar.')
  await initFinanceDB()
  return userId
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

function financingId(id:string) {
  return z.string().trim().min(1).max(191).refine(value=>!value.startsWith('bank:'),'Financiamento inválido.').parse(id)
}
async function ownedFinancing(uid:string,id:string) {
  const rows=await getDB()`SELECT id FROM finance_positions WHERE id=${id} AND user_id=${uid} AND kind IN ('loan','installment') LIMIT 1`
  if(!rows.length)throw Error('Financiamento não encontrado.')
}

export async function saveFinancing(input:FinancingInput):Promise<Position> {
  const uid=await user(),value=financingSchema.parse(input),sql=getDB()
  const id=value.id || crypto.randomUUID()
  if(value.id) {
    await ownedFinancing(uid,id)
    await sql`UPDATE finance_positions SET name=${value.name},kind=${value.kind},amount=${value.amount},
      payment=${value.payment},remaining=${value.remaining},payoff=${value.payoff},due_date=${value.dueDate},updated_at=CURRENT_TIMESTAMP
      WHERE id=${id} AND user_id=${uid} AND kind IN ('loan','installment')`
  } else {
    await sql`INSERT INTO finance_positions(id,user_id,name,kind,profile,amount,credit_limit,payment,remaining,payoff,due_date)
      VALUES(${id},${uid},${value.name},${value.kind},${'unassigned'},${value.amount},${0},${value.payment},${value.remaining},${value.payoff},${value.dueDate})`
  }
  const rows=await sql`SELECT id,name,kind,amount,credit_limit AS creditLimit,payment,remaining,payoff,
    DATE_FORMAT(due_date,'%Y-%m-%d') AS dueDate,updated_at AS updatedAt FROM finance_positions
    WHERE id=${id} AND user_id=${uid} AND kind IN ('loan','installment') LIMIT 1`
  if(!rows.length)throw Error('Não foi possível consultar o financiamento salvo.')
  const row=rows[0]
  revalidatePath('/')
  return {id:String(row.id),name:String(row.name),kind:row.kind as 'loan'|'installment',amount:Number(row.amount),
    limit:Number(row.creditLimit),payment:Number(row.payment),remaining:Number(row.remaining),payoff:row.payoff===null?null:Number(row.payoff),
    dueDate:row.dueDate===null?null:String(row.dueDate),updatedAt:String(row.updatedAt),source:'manual'}
}

export async function finishFinancing(recordId:string):Promise<void> {
  const uid=await user(),id=financingId(recordId)
  await ownedFinancing(uid,id)
  await getDB()`UPDATE finance_positions SET amount=0,payment=0,remaining=0,payoff=0,due_date=NULL,updated_at=CURRENT_TIMESTAMP
    WHERE id=${id} AND user_id=${uid} AND kind IN ('loan','installment')`
  revalidatePath('/')
}

export async function removeFinancing(recordId:string):Promise<void> {
  const uid=await user(),id=financingId(recordId)
  await ownedFinancing(uid,id)
  await getDB()`DELETE FROM finance_positions WHERE id=${id} AND user_id=${uid} AND kind IN ('loan','installment')`
  revalidatePath('/')
}
