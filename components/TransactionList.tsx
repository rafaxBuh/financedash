'use client'

import { ArrowLeftRight, Trash2 } from 'lucide-react'
import type { Transaction, TransferOverride } from '@/lib/types'
import { formatCurrency, formatShortDate } from '@/lib/utils'

interface Props {
  transactions: Transaction[]
  onDelete?: (id: string) => void | Promise<void>
  onCategorize?: (id: string, category: string | null) => void | Promise<void>
  onOriginChange?: (id: string, mode: TransferOverride) => void | Promise<void>
  categories?: { name: string; type: string }[]
  savingId?: string | null
  limit?: number
  showFilters?: boolean
  today?: string
}

const automaticValue = '__automatic__'

export default function TransactionList({ transactions, onDelete, onCategorize, onOriginChange, categories = [], savingId = null, limit, today }: Props) {
  const displayed = limit ? transactions.slice(0, limit) : transactions
  if (!displayed.length) return <p className="text-center py-12 text-text-muted text-sm">Nenhuma movimentação encontrada.</p>

  return <div className="divide-y divide-white/10">
    {displayed.map(transaction => {
      const automatic = Boolean(transaction.automaticCategory)
      const internal = transaction.transferStatus === 'internal', review = transaction.transferStatus === 'review'
      const scheduled = Boolean(today && transaction.date > today)
      const editable = Boolean(onCategorize || onOriginChange)
      const categoryOptions = Array.from(new Set([transaction.category, ...categories.filter(row => row.type === transaction.type).map(row => row.name)])).sort((a, b) => a.localeCompare(b, 'pt-BR'))
      return <article key={transaction.id} data-transaction-id={transaction.id} aria-label={`Movimentação: ${transaction.description}`} className={`py-4 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-3 ${editable ? 'xl:grid-cols-[minmax(0,1fr)_minmax(9rem,11rem)_minmax(9rem,11rem)_auto] xl:items-center' : ''}`}>
        <div className="min-w-0"><p className="text-white font-medium break-words">{transaction.description}</p><p className="text-text-muted text-xs mt-1 break-words">{formatShortDate(transaction.date)} · {transaction.accountName || 'Sem conta vinculada'}{!onCategorize ? ` · ${transaction.category}` : ''}</p>{(internal || review || scheduled) && <div className="flex flex-wrap gap-1.5 mt-2">{internal && <span className="inline-flex items-center gap-1 rounded-md bg-sky-400/10 px-2 py-1 text-[11px] text-sky-300"><ArrowLeftRight size={12}/>Entre minhas contas</span>}{review && <span title="Há movimentações semelhantes em contas diferentes. Confirme a origem." className="rounded-md bg-amber-400/10 px-2 py-1 text-[11px] text-amber-300">A conferir</span>}{scheduled && <span className="rounded-md bg-white/5 px-2 py-1 text-[11px] text-text-muted">Agendado</span>}</div>}</div>
        <div className={`text-right ${editable ? 'xl:col-start-4 xl:row-start-1' : ''}`}><span className={`font-semibold whitespace-nowrap ${internal ? 'text-sky-300' : transaction.type === 'income' ? 'text-success' : 'text-danger'}`}>{transaction.type === 'income' ? '+' : '−'} {formatCurrency(transaction.amount)}</span>{onDelete && <button onClick={() => { void onDelete(transaction.id) }} disabled={Boolean(savingId)} aria-label={`Excluir ${transaction.description}`} className="inline-flex items-center justify-center w-11 h-11 ml-1 rounded-lg text-text-muted hover:text-danger hover:bg-danger/10 disabled:opacity-40 align-middle"><Trash2 size={17}/></button>}</div>
        {editable && <div className="col-span-2 grid grid-cols-2 gap-2 xl:contents">{onCategorize && <div className={`min-w-0 xl:col-start-2 xl:row-start-1 ${!onOriginChange ? 'col-span-2 xl:col-span-1' : ''}`}><select aria-label={`Categoria de ${transaction.description}`} disabled={Boolean(savingId)} value={automatic && !transaction.categoryEdited ? automaticValue : transaction.category} onChange={event => { void onCategorize(transaction.id, event.target.value === automaticValue ? null : event.target.value) }} className="w-full min-w-0 bg-surface-2 border border-border rounded-lg px-2.5 sm:px-3 py-2.5 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-accent disabled:opacity-50">{automatic && <option value={automaticValue}>Automática · {transaction.automaticCategory}</option>}{categoryOptions.map(category => <option key={category} value={category}>{category}</option>)}</select></div>}{onOriginChange && <div className={`min-w-0 xl:col-start-3 xl:row-start-1 ${!onCategorize ? 'col-span-2 xl:col-span-1' : ''}`}><select aria-label={`Origem de ${transaction.description}`} disabled={Boolean(savingId)} value={transaction.transferOverride || 'auto'} onChange={event => { void onOriginChange(transaction.id, event.target.value as TransferOverride) }} className="w-full min-w-0 bg-surface-2 border border-border rounded-lg px-2.5 sm:px-3 py-2.5 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-accent disabled:opacity-50"><option value="auto">Origem automática</option><option value="internal">Entre minhas contas</option><option value="external">De terceiros</option></select></div>}</div>}
        {savingId === transaction.id && <span className="col-span-2 xl:col-span-4 text-xs text-text-muted">Salvando…</span>}
      </article>
    })}
  </div>
}
