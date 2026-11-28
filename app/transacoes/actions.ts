'use server'

import { revalidatePath } from 'next/cache'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { getDB, initDB } from '@/lib/db'
import { transactionSchema, safeId } from '@/lib/validate'
import type { Transaction } from '@/lib/types'
import { initPanoramaImport } from '@/lib/panorama-sync'
import type { TransferOverride } from '@/lib/types'

async function getAuthUserId(): Promise<string> {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) throw new Error('Não autorizado')
  return (session.user as { id: string }).id
}

export async function createTransaction(
  data: Omit<Transaction, 'id' | 'createdAt'>
): Promise<Transaction> {
  const userId = await getAuthUserId()

  const parsed = transactionSchema.safeParse(data)
  if (!parsed.success) throw new Error(parsed.error.issues[0].message)

  await initDB()
  const sql = getDB()

  const { description, amount, type, category, date } = parsed.data
  const id = safeId()

  const inserted = await sql`
    INSERT INTO transactions (id, user_id, description, amount, type, category, date)
    VALUES (${id}, ${userId}, ${description}, ${amount}, ${type}, ${category}, ${date})`
    const rows = inserted.affectedRows ? await sql`SELECT id, description, amount, type, category,
              DATE_FORMAT(date, '%Y-%m-%d') AS date,
              created_at AS "createdAt"
   FROM transactions WHERE id = ${id}` : []

  revalidatePath('/transacoes')
  revalidatePath('/')
  revalidatePath('/metas')
  return { ...rows[0], amount: Number(rows[0].amount) } as Transaction
}

export async function removeTransaction(id: string): Promise<void> {
  const userId = await getAuthUserId()

  if (!id?.trim()) throw new Error('ID inválido')

  await initDB()
  const sql = getDB()

  const result = await sql`
    UPDATE transactions SET deleted = TRUE
    WHERE id = ${id} AND user_id = ${userId}
  `
  if (result.affectedRows === 0) throw new Error('Transação não encontrada')

  revalidatePath('/transacoes')
  revalidatePath('/')
  revalidatePath('/metas')
}

export async function categorizeTransaction(id:string,category:string|null):Promise<{category:string;categoryEdited:boolean}> {
  const userId=await getAuthUserId()
  if(!id?.trim() || (category!==null && (!category.trim() || category.length>100)))throw Error('Categoria inválida.')
  await initPanoramaImport()
  const sql=getDB()
  const rows=await sql`SELECT t.type,d.automatic_category AS automaticCategory FROM transactions t
    LEFT JOIN panorama_transaction_details d ON d.transaction_id=t.id AND d.user_id=t.user_id
    WHERE t.id=${id} AND t.user_id=${userId} AND t.deleted=FALSE`
  const row=rows[0]
  if(!row)throw Error('Lançamento não encontrado.')
  const value=category?.trim() || row.automaticCategory
  if(!value)throw Error('Este lançamento não tem categoria automática.')
  if(category!==null) {
    const valid=await sql`SELECT id FROM categories WHERE name=${value} AND type=${row.type} LIMIT 1`
    if(!valid.length)throw Error('Categoria inválida para este lançamento.')
  }
  if(row.automaticCategory) {
    await sql`UPDATE panorama_transaction_details SET category_override=${category===null?null:value}
      WHERE user_id=${userId} AND transaction_id=${id}`
    await sql`UPDATE transactions t JOIN panorama_transaction_details d ON d.transaction_id=t.id AND d.user_id=t.user_id
      SET t.category=COALESCE(d.category_override,d.automatic_category) WHERE t.id=${id} AND t.user_id=${userId}`
  } else {
    await sql`UPDATE transactions SET category=${value} WHERE id=${id} AND user_id=${userId} AND deleted=FALSE`
  }
  revalidatePath('/transacoes');revalidatePath('/');revalidatePath('/metas')
  return {category:String(value),categoryEdited:Boolean(row.automaticCategory) && category!==null}
}

export async function setTransferClassification(id:string,mode:TransferOverride):Promise<void> {
  const userId=await getAuthUserId()
  if(!id?.trim() || id.length>191 || !['auto','internal','external'].includes(mode))throw Error('Classificação inválida.')
  await initPanoramaImport()
  const sql=getDB()
  const owned=await sql`SELECT id FROM transactions WHERE id=${id} AND user_id=${userId} AND deleted=FALSE`
  if(!owned.length)throw Error('Movimentação não encontrada.')
  await sql`INSERT INTO finance_transfer_overrides(user_id,record_id,mode) VALUES(${userId},${id},${mode})
    ON DUPLICATE KEY UPDATE mode=VALUES(mode)`
  revalidatePath('/');revalidatePath('/transacoes');revalidatePath('/metas')
}
