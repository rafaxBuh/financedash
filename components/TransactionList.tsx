'use client'

import { Trash2 } from 'lucide-react'
import type { Transaction } from '@/lib/types'
import { formatCurrency, formatShortDate } from '@/lib/utils'

interface Props {
  transactions: Transaction[]
  onDelete?: (id: string) => void | Promise<void>
  onCategorize?: (id: string, category: string | null) => void | Promise<void>
  categories?: { name: string; type: string }[]
  savingId?: string | null
  limit?: number
  showFilters?: boolean
}

const automaticValue = '__automatic__'

export default function TransactionList({ transactions, onDelete, onCategorize, categories = [], savingId = null, limit }: Props) {
  const displayed = limit ? transactions.slice(0, limit) : transactions
  if (!displayed.length) return <p className="text-center py-12 text-text-muted text-sm">Nenhuma movimentação encontrada.</p>

  return <div className="divide-y divide-white/10">
    {displayed.map(transaction => {
      const automatic = Boolean(transaction.automaticCategory)
      const categoryOptions = Array.from(new Set([transaction.category, ...categories.filter(row => row.type === transaction.type).map(row => row.name)])).sort((a, b) => a.localeCompare(b, 'pt-BR'))
      return <article key={transaction.id} aria-label={`Movimentação: ${transaction.description}`} className="py-4 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,13rem)_auto] sm:items-center">
        <div className="min-w-0"><p className="text-white font-medium break-words">{transaction.description}</p><p className="text-text-muted text-xs mt-1 break-words">{formatShortDate(transaction.date)} · {transaction.accountName || 'Sem conta vinculada'}{!onCategorize ? ` · ${transaction.category}` : ''}</p></div>
        <div className="text-right sm:col-start-3 sm:row-start-1"><span className={`font-semibold whitespace-nowrap ${transaction.type === 'income' ? 'text-success' : 'text-danger'}`}>{transaction.type === 'income' ? '+' : '−'} {formatCurrency(transaction.amount)}</span>{onDelete && <button onClick={() => { void onDelete(transaction.id) }} disabled={Boolean(savingId)} aria-label={`Excluir ${transaction.description}`} className="inline-flex items-center justify-center w-11 h-11 ml-1 rounded-lg text-text-muted hover:text-danger hover:bg-danger/10 disabled:opacity-40 align-middle"><Trash2 size={17}/></button>}</div>
        {onCategorize && <div className="col-span-2 sm:col-span-1 sm:col-start-2 sm:row-start-1"><select aria-label={`Categoria de ${transaction.description}`} disabled={Boolean(savingId)} value={automatic && !transaction.categoryEdited ? automaticValue : transaction.category} onChange={event => { void onCategorize(transaction.id, event.target.value === automaticValue ? null : event.target.value) }} className="w-full bg-surface-2 border border-border rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent disabled:opacity-50">{automatic && <option value={automaticValue}>Automática · {transaction.automaticCategory}</option>}{categoryOptions.map(category => <option key={category} value={category}>{category}</option>)}</select>{savingId === transaction.id && <span className="text-xs text-text-muted mt-1 block">Salvando…</span>}</div>}
      </article>
    })}
  </div>
}
