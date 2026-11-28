'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Search } from 'lucide-react'
import type { Transaction, TransactionType, TransferOverride } from '@/lib/types'
import { categorizeTransaction, createTransaction, removeTransaction, setTransferClassification } from './actions'
import { sortTransactionsByDate, getAvailableMonths, formatMonthLabel, formatCurrency } from '@/lib/utils'
import { classifyTransfers, economicTotals } from '@/lib/transfers'
import { todayKey } from '@/lib/finance'
import TransactionForm from '@/components/TransactionForm'
import TransactionList from '@/components/TransactionList'

interface Props {
  initialTransactions: Transaction[]
  initialCategories: { id: string; name: string; type: string }[]
  today?: string
}

const controlClass = 'min-w-0 w-full bg-surface-2 border border-border rounded-lg px-3 py-2.5 text-text-primary text-sm focus:outline-none focus:ring-2 focus:ring-accent'
const searchKey = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR')
type CategoryEdit = Pick<Transaction, 'category' | 'categoryEdited'>

export default function TransacoesClient({ initialTransactions, initialCategories, today = todayKey() }: Props) {
  const router = useRouter()
  const [transactions, setTransactions] = useState(initialTransactions)
  const [search, setSearch] = useState('')
  const [filterAccount, setFilterAccount] = useState('all')
  const [filterFlow, setFilterFlow] = useState('all')
  const [filterType, setFilterType] = useState<TransactionType | 'all'>('all')
  const [filterCategory, setFilterCategory] = useState('all')
  const [filterMonth, setFilterMonth] = useState('all')
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc')
  const [visibleCount, setVisibleCount] = useState(50)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const localEdits = useRef(new Map<string, CategoryEdit>())
  const originEdits = useRef(new Map<string, Exclude<TransferOverride, 'auto'> | null>())
  const removedIds = useRef(new Set<string>())

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const accountId = params.get('conta'), flow = params.get('fluxo')
    if (accountId) setFilterAccount(accountId)
    if (flow && ['internal', 'external', 'review'].includes(flow)) setFilterFlow(flow)
  }, [])
  useEffect(() => {
    setTransactions(initialTransactions.filter(row => !removedIds.current.has(row.id)).map(row => {
      const edit = localEdits.current.get(row.id)
      if (edit && row.category === edit.category && Boolean(row.categoryEdited) === Boolean(edit.categoryEdited)) localEdits.current.delete(row.id)
      const hasOriginEdit = originEdits.current.has(row.id), origin = originEdits.current.get(row.id) ?? null
      if (hasOriginEdit && (row.transferOverride === 'auto' ? null : row.transferOverride ?? null) === origin) originEdits.current.delete(row.id)
      return { ...row, ...(edit || {}), ...(hasOriginEdit ? { transferOverride: origin } : {}) }
    }))
    for (const id of removedIds.current) if (!initialTransactions.some(row => row.id === id)) removedIds.current.delete(id)
  }, [initialTransactions])
  useEffect(() => { setVisibleCount(50) }, [search, filterAccount, filterFlow, filterType, filterCategory, filterMonth, sortOrder])

  async function handleAdd(data: Omit<Transaction, 'id' | 'createdAt'>) {
    setError(''); setMessage('')
    try {
      const added = await createTransaction(data)
      setTransactions(previous => [added, ...previous.filter(row => row.id !== added.id)])
      setMessage('Lançamento adicionado.')
      router.refresh()
    } catch {
      setError('Não foi possível adicionar o lançamento.')
      throw new Error('Não foi possível adicionar o lançamento.')
    }
  }
  async function handleDelete(id: string) {
    if (savingId) return
    setSavingId(id); setError(''); setMessage('')
    try {
      await removeTransaction(id)
      removedIds.current.add(id)
      localEdits.current.delete(id)
      originEdits.current.delete(id)
      setTransactions(previous => previous.filter(row => row.id !== id))
      setMessage('Lançamento excluído.')
      router.refresh()
    } catch { setError('Não foi possível excluir o lançamento.') }
    finally { setSavingId(null) }
  }

  async function handleOrigin(id: string, mode: TransferOverride) {
    if (savingId) return
    const previous = transactions.find(row => row.id === id)
    if (!previous) return
    const override = mode === 'auto' ? null : mode
    originEdits.current.set(id, override)
    setTransactions(rows => rows.map(row => row.id === id ? { ...row, transferOverride: override } : row))
    setSavingId(id); setError(''); setMessage('')
    try {
      await setTransferClassification(id, mode)
      setMessage(mode === 'auto' ? 'Origem automática restaurada.' : mode === 'internal' ? 'Transferência entre suas contas confirmada.' : 'Movimentação de terceiros confirmada.')
      router.refresh()
    } catch {
      originEdits.current.delete(id)
      setTransactions(rows => rows.map(row => row.id === id ? { ...row, transferOverride: previous.transferOverride } : row))
      setError('Não foi possível salvar a origem. Tente novamente.')
    } finally { setSavingId(null) }
  }

  // Keep counterpart accounts and dates available while matching transfer legs.
  const classified = useMemo(() => classifyTransfers(transactions), [transactions])
  async function handleCategorize(id: string, category: string | null) {
    if (savingId) return
    const previous = transactions.find(row => row.id === id)
    if (!previous) return
    const value = category ?? previous.automaticCategory
    if (!value) return
    const edit = { category: value, categoryEdited: category !== null }
    localEdits.current.set(id, edit)
    setTransactions(rows => rows.map(row => row.id === id ? { ...row, ...edit } : row))
    setSavingId(id); setError(''); setMessage('')
    try {
      const saved = await categorizeTransaction(id, category)
      localEdits.current.set(id, saved)
      setTransactions(rows => rows.map(row => row.id === id ? { ...row, ...saved } : row))
      setMessage(category === null ? 'Categoria automática restaurada.' : 'Categoria salva.')
      router.refresh()
    } catch {
      localEdits.current.delete(id)
      setTransactions(rows => rows.map(row => row.id === id ? previous : row))
      setError('Não foi possível salvar a categoria. Tente novamente.')
    } finally { setSavingId(null) }
  }

  const accounts = useMemo(() => {
    const names = new Map<string, string>()
    transactions.forEach(row => { if (row.accountId) names.set(row.accountId, row.accountName || 'Conta bancária') })
    if (filterAccount !== 'all' && filterAccount !== 'manual' && !names.has(filterAccount)) names.set(filterAccount, 'Conta sem lançamentos')
    return Array.from(names, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  }, [transactions, filterAccount])
  const availableMonths = useMemo(() => getAvailableMonths(transactions), [transactions])
  const allCategories = useMemo(() => Array.from(new Set([
    ...initialCategories.filter(row => filterType === 'all' || row.type === filterType).map(row => row.name),
    ...transactions.filter(row => filterType === 'all' || row.type === filterType).map(row => row.category),
  ])).sort((a, b) => a.localeCompare(b, 'pt-BR')), [filterType, initialCategories, transactions])
  const filtered = useMemo(() => {
    const query = searchKey(search.trim())
    const rows = classified.filter(row =>
      (!query || searchKey(`${row.description} ${row.category} ${row.accountName || ''}`).includes(query)) &&
      (filterAccount === 'all' || (filterAccount === 'manual' ? !row.accountId : row.accountId === filterAccount)) &&
      (filterFlow === 'all' || row.transferStatus === filterFlow) &&
      (filterType === 'all' || row.type === filterType) &&
      (filterCategory === 'all' || row.category === filterCategory) &&
      (filterMonth === 'all' || row.date.startsWith(filterMonth))
    )
    const sorted = sortTransactionsByDate(rows)
    return sortOrder === 'asc' ? sorted.reverse() : sorted
  }, [classified, search, filterAccount, filterFlow, filterType, filterCategory, filterMonth, sortOrder])
  const realized = useMemo(() => filtered.filter(row => row.date <= today), [filtered, today])
  const totals = useMemo(() => economicTotals(realized), [realized])

  return <div className="p-4 sm:p-6 lg:p-8 space-y-5 max-w-7xl mx-auto">
    <header className="flex items-center justify-between gap-4 flex-wrap"><h1 className="text-2xl font-bold">Extrato</h1><TransactionForm onAdd={handleAdd} categories={initialCategories}/></header>
    <div className="bg-surface border border-border rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
      <div className="relative"><Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted"/><input aria-label="Buscar no extrato" placeholder="Buscar no extrato" value={search} onChange={event => setSearch(event.target.value)} className={`${controlClass} pl-9`}/></div>
      <select aria-label="Conta" value={filterAccount} onChange={event => setFilterAccount(event.target.value)} className={controlClass}><option value="all">Todas as contas</option>{accounts.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}{transactions.some(row => !row.accountId) && <option value="manual">Sem conta vinculada</option>}</select>
      <select aria-label="Fluxo" value={filterFlow} onChange={event => setFilterFlow(event.target.value)} className={controlClass}><option value="all">Todas as movimentações</option><option value="external">Recebimentos e pagamentos</option><option value="internal">Entre minhas contas</option><option value="review">A conferir</option></select>
      <select aria-label="Tipo" value={filterType} onChange={event => { setFilterType(event.target.value as TransactionType | 'all'); setFilterCategory('all') }} className={controlClass}><option value="all">Entradas e saídas</option><option value="income">Entradas</option><option value="expense">Saídas</option></select>
      <select aria-label="Categoria" value={filterCategory} onChange={event => setFilterCategory(event.target.value)} className={controlClass}><option value="all">Todas as categorias</option>{allCategories.map(category => <option key={category} value={category}>{category}</option>)}</select>
      <select aria-label="Mês" value={filterMonth} onChange={event => setFilterMonth(event.target.value)} className={controlClass}><option value="all">Todos os meses</option>{availableMonths.map(month => <option key={month} value={month}>{formatMonthLabel(month)}</option>)}</select>
    </div>
    {error && <p role="alert" className="text-danger bg-danger/10 border border-danger/20 rounded-lg px-4 py-3 text-sm">{error}</p>}
    {message && <p role="status" className="text-success text-sm">{message}</p>}
    <div className="grid sm:grid-cols-3 gap-3"><div className="rounded-xl border border-emerald-400/15 bg-emerald-400/[0.03] px-4 py-3"><p className="text-xs text-text-secondary">Recebido de fora</p><p className="text-lg font-semibold text-emerald-300 mt-1">{formatCurrency(totals.externalIncome)}</p></div><div className="rounded-xl border border-orange-400/15 bg-orange-400/[0.03] px-4 py-3"><p className="text-xs text-text-secondary">Pago a terceiros</p><p className="text-lg font-semibold text-orange-300 mt-1">{formatCurrency(totals.externalExpense)}</p></div><div className="rounded-xl border border-sky-400/15 bg-sky-400/[0.03] px-4 py-3"><p className="text-xs text-text-secondary">Entre minhas contas</p><p className="text-lg font-semibold text-sky-300 mt-1">{totals.internalCount} {totals.internalCount === 1 ? 'movimentação' : 'movimentações'}</p><p className="text-xs text-text-muted mt-1">Entradas {formatCurrency(totals.internalIncome)} · Saídas {formatCurrency(totals.internalExpense)}</p></div></div>
    <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-text-muted"><p>Extrato bruto: + {formatCurrency(totals.grossIncome)} · − {formatCurrency(totals.grossExpense)}{filtered.length !== realized.length ? ' · agendados fora dos totais' : ''}</p><span>{filtered.length} lançamento{filtered.length === 1 ? '' : 's'}</span></div>
    {totals.reviewCount > 0 && <p className="text-xs text-amber-200/90">{totals.reviewCount} movimentações a conferir ainda estão nos recebimentos e pagamentos. Confirme a origem em cada linha.</p>}
    <div className="flex justify-end"><button onClick={() => setSortOrder(value => value === 'desc' ? 'asc' : 'desc')} className="text-sm text-text-secondary border border-border rounded-lg px-3 py-2 hover:bg-surface-2">{sortOrder === 'desc' ? 'Mais recentes' : 'Mais antigos'}</button></div>
    <section aria-label="Movimentações" className="bg-surface border border-border rounded-xl px-3 sm:px-5"><TransactionList transactions={filtered.slice(0, visibleCount)} onDelete={handleDelete} onCategorize={handleCategorize} onOriginChange={handleOrigin} categories={initialCategories} savingId={savingId} today={today}/></section>
    {filtered.length > visibleCount && <div className="text-center"><button onClick={() => setVisibleCount(value => value + 50)} className="border border-border rounded-lg px-5 py-3 text-sm hover:bg-surface-2">Mostrar mais {Math.min(50, filtered.length - visibleCount)}</button></div>}
  </div>
}
