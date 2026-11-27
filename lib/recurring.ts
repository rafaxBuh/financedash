import { addDays, addWeeks, addMonths, addYears, format, parseISO } from 'date-fns'
import { getDB } from './db'
import { safeId } from './validate'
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

export async function processDueRecurring(userId: string): Promise<void> {
  try {
    const sql = getDB()
    const today = format(new Date(), 'yyyy-MM-dd')

    const due = await sql`
      SELECT id, frequency,
             to_char(next_date, 'YYYY-MM-DD') AS next_date,
             to_char(end_date,  'YYYY-MM-DD') AS end_date
      FROM recurring_transactions
      WHERE active = TRUE AND user_id = ${userId} AND next_date <= ${today}
    `

    for (const r of due) {
      const endDate = r.end_date as string | null

      if (endDate && r.next_date > endDate) {
        await sql`
          UPDATE recurring_transactions SET active = FALSE
          WHERE id = ${r.id} AND user_id = ${userId} AND active AND next_date = ${r.next_date}
        `
        continue
      }

      const next = nextOccurrence(r.next_date as string, r.frequency as Frequency)
      await sql`
        WITH occurrence AS (
          UPDATE recurring_transactions
          SET next_date = ${next}, active = ${!endDate || next <= endDate}
          WHERE id = ${r.id} AND user_id = ${userId} AND active AND next_date = ${r.next_date}
          RETURNING user_id, description, amount, type, category
        )
        INSERT INTO transactions (id, user_id, description, amount, type, category, date)
        SELECT ${safeId()}, user_id, description, amount, type, category, ${r.next_date}::date FROM occurrence
      `
    }
  } catch {
    console.error('Falha ao processar recorrências')
  }
}
