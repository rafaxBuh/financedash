import { notFound } from 'next/navigation'
import { addDays, parseISO } from 'date-fns'
import FinanceDashboard from '@/components/FinanceDashboard'
import { dateKey, todayKey, type FinanceTransaction, type FinanceRecurring, type Position } from '@/lib/finance'
export const dynamic = 'force-dynamic'
export default function Demo() {
  if (process.env.NODE_ENV !== 'development') notFound()
  const today = todayKey()
  const offset = (days: number) => dateKey(addDays(parseISO(today), days))
  const transactions: FinanceTransaction[] = [
    { id: '1', description: 'Salário', amount: 8500, type: 'income', category: 'Salário', date: offset(-5), profile: 'PF', createdAt: today },
    { id: '2', description: 'Supermercado', amount: 486.9, type: 'expense', category: 'Alimentação', date: offset(-1), profile: 'PF', createdAt: today },
    { id: '3', description: 'Aluguel', amount: 2400, type: 'expense', category: 'Moradia', date: offset(-3), profile: 'PF', createdAt: today },
    { id: '4', description: 'Cliente · projeto de novembro', amount: 12000, type: 'income', category: 'Serviços', date: offset(-7), profile: 'PJ', createdAt: today },
    { id: '5', description: 'Software de gestão', amount: 349, type: 'expense', category: 'Operação', date: offset(-2), profile: 'PJ', createdAt: today },
    { id: '6', description: 'Transporte', amount: 128, type: 'expense', category: 'Transporte', date: today, profile: 'PF', createdAt: today },
    { id: '7', description: 'Recebimento agendado', amount: 3200, type: 'income', category: 'Serviços', date: offset(3), profile: 'PJ', createdAt: today },
  ].sort((a, b) => b.date.localeCompare(a.date)) as FinanceTransaction[]
  const recurring: FinanceRecurring[] = [{ id: 'r', description: 'Internet residencial', amount: 119.9, type: 'expense', category: 'Moradia', profile: 'PF', frequency: 'monthly', startDate: today, nextDate: offset(2), endDate: null, active: true, createdAt: today }]
  const positions: Position[] = [
    { id: 'p1', name: 'Conta pessoal', kind: 'account', profile: 'PF', amount: 4200, limit: 0, payment: 0, dueDate: null, remaining: 0, payoff: null, updatedAt: today },
    { id: 'p2', name: 'Conta da empresa', kind: 'account', profile: 'PJ', amount: 18000, limit: 0, payment: 0, dueDate: null, remaining: 0, payoff: null, updatedAt: today },
    { id: 'p3', name: 'Cartão pessoal', kind: 'card', profile: 'PF', amount: 2300, limit: 10000, payment: 1250, dueDate: offset(4), remaining: 0, payoff: null, updatedAt: today },
    { id: 'p4', name: 'Capital de giro', kind: 'loan', profile: 'PJ', amount: 15000, limit: 0, payment: 1500, dueDate: offset(5), remaining: 12, payoff: 15000, updatedAt: today },
    { id: 'p5', name: 'Notebook', kind: 'installment', profile: 'PJ', amount: 2400, limit: 0, payment: 400, dueDate: offset(8), remaining: 6, payoff: 2200, updatedAt: today },
  ]
  return <FinanceDashboard transactions={transactions} recurring={recurring} positions={positions.map(p => ({ ...p, updatedAt: `${today}T12:00:00-03:00` }))} today={today} demo />
}
