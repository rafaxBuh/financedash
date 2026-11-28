import { addDays, addMonths, addWeeks, addYears, format, parseISO } from 'date-fns'
import type { RecurringTransaction, Transaction } from './types'
export type Profile = 'PF' | 'PJ' | 'unassigned'
export type FinanceTransaction = Transaction & { profile: Profile }
export type FinanceRecurring = RecurringTransaction & { profile: Profile }
export interface Position {
  id: string; name: string; kind: 'account' | 'card' | 'loan' | 'installment'; profile: Profile
  amount: number; limit: number; payment: number; dueDate: string | null; remaining: number; payoff: number | null; updatedAt: string
  source?: 'manual' | 'belvo'
}
export interface ForecastEntry { id: string; description: string; date: string; amount: number; type: 'income' | 'expense'; source: string }
export function todayKey() { const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()); return ['year', 'month', 'day'].map(key => parts.find(p => p.type === key)!.value).join('-') }
export const dateKey = (date: Date) => format(date, 'yyyy-MM-dd')
export const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
export const sum = (rows: { amount: number; type: string }[], type: string) => rows.filter(r => r.type === type).reduce((s, r) => s + r.amount, 0)
export function forecast(transactions: FinanceTransaction[], recurring: FinanceRecurring[], positions: Position[], today: string, forecastDays = 7) {
  const end = dateKey(addDays(parseISO(today), forecastDays - 1))
  const entries: ForecastEntry[] = transactions.filter(t => t.date > today && t.date <= end).map(t => ({ ...t, source: 'Lançamento agendado' }))
  for (const r of recurring.filter(r => r.active)) {
    let cursor = r.nextDate
    let steps = 0
    while (cursor <= end && (!r.endDate || cursor <= r.endDate) && steps++ < 10000) {
      if (cursor >= today) entries.push({ id: `${r.id}-${cursor}`, description: r.description, date: cursor, amount: r.amount, type: r.type, source: 'Recorrência prevista' })
      const date = parseISO(cursor)
      cursor = dateKey(r.frequency === 'daily' ? addDays(date, 1) : r.frequency === 'weekly' ? addWeeks(date, 1) : r.frequency === 'monthly' ? addMonths(date, 1) : addYears(date, 1))
    }
  }
  for (const p of positions) if (p.kind !== 'account' && p.dueDate && p.dueDate >= today && p.dueDate <= end && p.payment > 0) entries.push({ id: p.id, description: p.name, date: p.dueDate, amount: p.payment, type: 'expense', source: p.kind === 'card' ? 'Fatura informada' : 'Parcela informada' })
  return entries.sort((a, b) => a.date.localeCompare(b.date))
}
export function analyze(transactions: FinanceTransaction[], recurring: FinanceRecurring[], positions: Position[], today: string, days: number, forecastDays = 7) {
  const start = dateKey(addDays(parseISO(today), 1 - days))
  const period = transactions.filter(t => t.date >= start && t.date <= today)
  const historical = transactions.filter(t => t.date <= today)
  const bankAccounts = positions.filter(p => p.kind === 'account' && p.source === 'belvo')
  const accounts = bankAccounts.length ? bankAccounts : positions.filter(p => p.kind === 'account')
  const balance = accounts.length ? accounts.reduce((s, p) => s + p.amount, 0) : sum(historical, 'income') - sum(historical, 'expense')
  const categories = Object.entries(period.filter(t => t.type === 'expense').reduce<Record<string, number>>((map, t) => { map[t.category] = (map[t.category] || 0) + t.amount; return map }, {})).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)
  const upcoming = forecast(transactions, recurring, positions, today, forecastDays)
  let projected = balance
  const projection = Array.from({ length: forecastDays }, (_, index) => {
    const date = dateKey(addDays(parseISO(today), index))
    projected += sum(upcoming.filter(t => t.date === date), 'income') - sum(upcoming.filter(t => t.date === date), 'expense')
    return { date, saldo: projected }
  })
  const daily = Array.from({ length: days }, (_, index) => { const date = dateKey(addDays(parseISO(start), index)); const rows = period.filter(t => t.date === date); return { date, Entradas: sum(rows, 'income'), Saídas: sum(rows, 'expense') } })
  return { period, balance, balanceSource: bankAccounts.length ? 'Saldo bancário na última coleta' : accounts.length ? 'Saldo informado' : 'Saldo do extrato', categories, upcoming, projection, daily, available: Math.max(0, Math.min(balance, ...projection.map(p => p.saldo))) }
}
