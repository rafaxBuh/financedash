import { addDays, addMonths, addWeeks, addYears, format, parseISO } from 'date-fns'
import type { RecurringTransaction, Transaction } from './types'
import { classifyTransfers, economicTotals, internalTransferEvents, moneyCents } from './transfers'
export type Profile = 'PF' | 'PJ' | 'unassigned'
export type FinanceTransaction = Transaction & { profile?: Profile }
export type FinanceRecurring = RecurringTransaction & { profile?: Profile }
export interface Position {
  id: string; name: string; kind: 'account' | 'card' | 'loan' | 'installment'; profile?: Profile
  amount: number; limit: number; payment: number; dueDate: string | null; remaining: number; payoff: number | null; updatedAt: string
  source?: 'manual' | 'belvo'
}
export interface ForecastEntry { id: string; description: string; date: string; amount: number; type: 'income' | 'expense'; source: string }
export function todayKey() { const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()); return ['year', 'month', 'day'].map(key => parts.find(p => p.type === key)!.value).join('-') }
export const dateKey = (date: Date) => format(date, 'yyyy-MM-dd')
export const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
export const sum = (rows: { amount: number; type: string }[], type: string) => rows.filter(r => r.type === type).reduce((s, r) => s + moneyCents(r.amount), 0) / 100
function horizon(value:number) { return [7,14,21,30].includes(value)?value:7 }
export function forecast(transactions: FinanceTransaction[], recurring: FinanceRecurring[], positions: Position[], today: string, forecastDays = 7) {
  forecastDays=horizon(forecastDays)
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
export interface AnalysisOptions { accountId?: string }
export function analyze(transactions: FinanceTransaction[], recurring: FinanceRecurring[], positions: Position[], today: string, days: number, forecastDays = 7, options:AnalysisOptions={}) {
  days=Math.max(1,Math.min(366,Math.floor(Number.isFinite(days)?days:30)))
  forecastDays=horizon(forecastDays)
  const start = dateKey(addDays(parseISO(today), 1 - days))
  // Keep the other account and the other date available while identifying both legs.
  const classified=classifyTransfers(transactions)
  const scoped=options.accountId?classified.filter(row=>row.accountId===options.accountId):classified
  const scopedPositions=options.accountId?positions.filter(row=>row.source==='belvo' && row.id===`bank:${options.accountId}`):positions
  const scopedRecurring=options.accountId?[]:recurring
  const period = scoped.filter(t => t.date >= start && t.date <= today)
  const economicPeriod=period.filter(t=>t.transferStatus!=='internal')
  const historical = scoped.filter(t => t.date <= today)
  const bankAccounts = scopedPositions.filter(p => p.kind === 'account' && p.source === 'belvo')
  const accounts = bankAccounts.length ? bankAccounts : scopedPositions.filter(p => p.kind === 'account')
  const balance = accounts.length ? accounts.reduce((s, p) => s + moneyCents(p.amount), 0)/100 : (moneyCents(sum(historical, 'income')) - moneyCents(sum(historical, 'expense')))/100
  const categories = Object.entries(economicPeriod.filter(t => t.type === 'expense').reduce<Record<string, number>>((map, t) => { map[t.category] = (map[t.category] || 0) + moneyCents(t.amount); return map }, {})).map(([name, value]) => ({ name, value:value/100 })).sort((a, b) => b.value - a.value)
  const upcoming = forecast(scoped, scopedRecurring, scopedPositions, today, forecastDays)
  let projected = moneyCents(balance)
  const projection = Array.from({ length: forecastDays }, (_, index) => {
    const date = dateKey(addDays(parseISO(today), index))
    projected += moneyCents(sum(upcoming.filter(t => t.date === date), 'income')) - moneyCents(sum(upcoming.filter(t => t.date === date), 'expense'))
    return { date, saldo: projected/100 }
  })
  const transferEvents=internalTransferEvents(period)
  const daily = Array.from({ length: days }, (_, index) => {
    const date = dateKey(addDays(parseISO(start), index)), rows = economicPeriod.filter(t => t.date === date), raw=period.filter(t=>t.date===date)
    return { date, Entradas: sum(rows, 'income'), Saídas: sum(rows, 'expense'),
      Transferências:transferEvents.filter(event=>event.date===date).reduce((sum,event)=>sum+moneyCents(event.amount),0)/100,
      Movimentação:(moneyCents(sum(raw,'income'))+moneyCents(sum(raw,'expense')))/100 }
  })
  return { period, ...economicTotals(period), balance, balanceSource: bankAccounts.length ? 'Saldo bancário na última coleta' : accounts.length ? 'Saldo informado' : 'Saldo do extrato', categories, upcoming, projection, daily, available: Math.max(0, Math.min(balance, ...projection.map(p => p.saldo))) }
}
