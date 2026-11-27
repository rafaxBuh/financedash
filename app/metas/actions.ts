'use server'

import { revalidatePath } from 'next/cache'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { getDB, initDB } from '@/lib/db'
import { goalSchema, goalContributionSchema, safeId } from '@/lib/validate'

async function getAuthUserId(): Promise<string> {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) throw new Error('Não autorizado')
  return session.user.id
}

function revalidateAll() {
  revalidatePath('/metas')
  revalidatePath('/transacoes')
  revalidatePath('/')
}

export async function createGoal(data: {
  name: string
  type: string
  target_amount: number
  category: string | null
  deadline: string | null
}): Promise<void> {
  const userId = await getAuthUserId()

  const parsed = goalSchema.safeParse(data)
  if (!parsed.success) throw new Error(parsed.error.issues[0].message)

  await initDB()
  const sql = getDB()

  const { name, type, target_amount, category, deadline } = parsed.data
  const id = safeId()

  await sql`
    INSERT INTO goals (id, user_id, name, type, target_amount, category, deadline)
    VALUES (${id}, ${userId}, ${name}, ${type}, ${target_amount}, ${category ?? null}, ${deadline ?? null})
  `

  revalidateAll()
}

export async function deleteGoal(id: string): Promise<void> {
  const userId = await getAuthUserId()
  await initDB()
  const sql = getDB()

  const result = await sql`
    DELETE FROM goals WHERE id = ${id} AND user_id = ${userId} RETURNING id
  `
  if (result.length === 0) throw new Error('Meta não encontrada')

  revalidateAll()
}

export async function addContribution(data: {
  goalId: string
  amount: number
  note?: string
  date: string
}): Promise<void> {
  const userId = await getAuthUserId()

  const parsed = goalContributionSchema.safeParse({
    amount: data.amount,
    note: data.note,
    date: data.date,
  })
  if (!parsed.success) throw new Error(parsed.error.issues[0].message)

  await initDB()
  const sql = getDB()

  const contributionDate = parsed.data.date ?? new Date().toISOString().split('T')[0]

  const rows = await sql`
    WITH owned AS (
      SELECT id, name FROM goals WHERE id = ${data.goalId} AND user_id = ${userId}
      FOR KEY SHARE
    ), contribution AS (
      INSERT INTO goal_contributions (id, goal_id, amount, note, date)
      SELECT ${safeId()}, id, ${parsed.data.amount}, ${parsed.data.note ?? null}, ${contributionDate}::date FROM owned
      RETURNING goal_id
    )
    INSERT INTO transactions (id, user_id, description, amount, type, category, date)
    SELECT ${safeId()}, ${userId}, 'Meta: ' || owned.name || ${parsed.data.note?.trim() ? ' — ' + parsed.data.note.trim() : ''},
           ${parsed.data.amount}, 'expense', 'Outros', ${contributionDate}::date
    FROM contribution JOIN owned ON owned.id = contribution.goal_id
    RETURNING id
  `
  if (!rows.length) throw new Error('Meta não encontrada')

  revalidateAll()
}
