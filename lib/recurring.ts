import { addDays, addWeeks, addMonths, addYears, format, parseISO } from 'date-fns'
import { createHash } from 'node:crypto'
import { getDB } from './db'
import { todayKey } from './finance'
import type { Frequency } from './types'

function nextOccurrence(dateStr: string, frequency: Frequency): string {
  const date = parseISO(dateStr)
  let next: Date
  switch (frequency) {
    case 'daily':   next = addDays(date, 1);   break
    case 'weekly':  next = addWeeks(date, 1);  break
    case 'monthly': next = addMonths(date, 1); break
    case 'yearly':  next = addYears(date, 1);  break
  }
  return format(next, 'yyyy-MM-dd')
}

export async function processDueRecurring(userId:string): Promise<void> {
    if(!userId?.trim())throw new Error('Usuário inválido.')
    const sql = getDB()
    const today = todayKey()

    const due = await sql`
      SELECT id, user_id, description, amount, type, category, frequency,
             DATE_FORMAT(next_date, '%Y-%m-%d') AS next_date,
             DATE_FORMAT(end_date, '%Y-%m-%d') AS end_date
      FROM recurring_transactions
      WHERE user_id = ${userId} AND active = TRUE AND next_date <= ${today}
    `

    for (const r of due) {
      const endDate = r.end_date as string | null

      // If end_date passed, deactivate without generating a transaction
      if (endDate && r.next_date > endDate) {
        await sql`UPDATE recurring_transactions SET active = FALSE
          WHERE id = ${r.id} AND user_id = ${userId} AND next_date = ${r.next_date} AND active = TRUE`
        continue
      }

      // Both requests can read the same due date; the occurrence identity must
      // therefore be stable before either request advances next_date.
      const txId = `recurring_${createHash('sha256').update(userId).update('\0').update(String(r.id)).update('\0').update(String(r.next_date)).digest('hex')}`
      await sql`
        INSERT INTO transactions (id, user_id, description, amount, type, category, date)
        VALUES (${txId}, ${userId}, ${r.description}, ${r.amount}, ${r.type}, ${r.category}, ${r.next_date})
        ON DUPLICATE KEY UPDATE id = id
      `

      const next = nextOccurrence(r.next_date as string, r.frequency as Frequency)

      // If next occurrence is past end_date, deactivate instead of scheduling another
      if (endDate && next > endDate) {
        await sql`
          UPDATE recurring_transactions SET next_date = ${next}, active = FALSE
          WHERE id = ${r.id} AND user_id = ${userId} AND next_date = ${r.next_date} AND active = TRUE
        `
      } else {
        await sql`UPDATE recurring_transactions SET next_date = ${next}
          WHERE id = ${r.id} AND user_id = ${userId} AND next_date = ${r.next_date} AND active = TRUE`
      }
    }
}
