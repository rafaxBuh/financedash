'use client'

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { CheckCircle2, Landmark, Pencil, Plus, Trash2, Wallet, X } from 'lucide-react'
import { money, type Position } from '@/lib/finance'
import { financingSchema, summarizeFinancings, type FinancingInput } from '@/lib/financing'
import { finishFinancing, removeFinancing, saveFinancing } from '@/app/finance-actions'

type Props = { positions: Position[]; today: string; demo?: boolean }
const controlClass = 'w-full rounded-xl border border-white/15 bg-[#141414] px-3 py-2.5 text-white focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:opacity-50'
const dateLabel = (value: string) => `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}`
const manualFinancings = (rows: Position[]) => rows.filter(row => row.source !== 'belvo' && (row.kind === 'loan' || row.kind === 'installment'))
const axisMoney = (value: number) => new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(value)
const matches = (left: Position, right: Position) => ['name', 'kind', 'amount', 'payment', 'remaining', 'dueDate', 'payoff'].every(key => left[key as keyof Position] === right[key as keyof Position])

function currencyInput(value: number) {
  return new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)
}
function parseCurrency(value: string): number {
  const normalized = value.trim().replace(/\s/g, '')
  // Accept Brazilian grouping/commas and an ungrouped decimal point.
  // Never turn malformed text or missing amounts into zero.
  if (/^\d+\.\d{1,2}$/.test(normalized)) return Number(normalized)
  if (!/^(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?$/.test(normalized)) return Number.NaN
  return Number(normalized.replace(/\./g, '').replace(',', '.'))
}

export default function FinancingPanel({ positions, today, demo = false }: Props) {
  const router = useRouter()
  const [records, setRecords] = useState(() => manualFinancings(positions))
  const [metric, setMetric] = useState<'amount' | 'payment'>('amount')
  const [editor, setEditor] = useState<Position | 'new' | null>(null)
  const [busyId, setBusyId] = useState(''), [message, setMessage] = useState(''), [error, setError] = useState('')
  const localChanges = useRef(new Map<string, Position>())
  const removedIds = useRef(new Set<string>())

  useEffect(() => {
    const incoming = manualFinancings(positions)
    setRecords(() => {
      const rows = incoming.filter(row => !removedIds.current.has(row.id)).map(row => {
        const local = localChanges.current.get(row.id)
        if (local && matches(local, row)) localChanges.current.delete(row.id)
        return local || row
      })
      for (const [id, row] of localChanges.current) if (!rows.some(item => item.id === id) && !removedIds.current.has(id)) rows.push(row)
      return rows
    })
    for (const id of removedIds.current) if (!incoming.some(row => row.id === id)) removedIds.current.delete(id)
  }, [positions])

  const totals = useMemo(() => summarizeFinancings(records), [records])
  const active = useMemo(() => records.filter(row => row.amount > 0).sort((a, b) => b.amount - a.amount), [records])
  const paid = records.filter(row => row.amount <= 0)
  const chartRows = useMemo(() => [...active].sort((a, b) => b[metric] - a[metric]), [active, metric])
  const pending = demo || Boolean(busyId)

  function remember(row: Position) {
    localChanges.current.set(row.id, row)
    setRecords(previous => [row, ...previous.filter(item => item.id !== row.id)])
  }
  async function save(input: FinancingInput) {
    if (demo) return
    setBusyId(input.id || 'new'); setMessage(''); setError('')
    try {
      const saved = await saveFinancing(input)
      remember(saved)
      setEditor(null)
      setMessage(input.id ? 'Financiamento atualizado.' : 'Financiamento cadastrado.')
      router.refresh()
    } finally { setBusyId('') }
  }
  async function settle(row: Position) {
    if (pending || !window.confirm(`Marcar ${row.name} como quitado? O saldo e as parcelas serão zerados.`)) return
    setBusyId(row.id); setError(''); setMessage('')
    try {
      await finishFinancing(row.id)
      remember({ ...row, amount: 0, payment: 0, remaining: 0, dueDate: null, payoff: 0, updatedAt: new Date().toISOString() })
      setMessage('Financiamento marcado como quitado.')
      router.refresh()
    } catch { setError('Não foi possível atualizar o financiamento.') }
    finally { setBusyId('') }
  }
  async function remove(row: Position) {
    if (pending || !window.confirm(`Excluir o financiamento ${row.name}?`)) return
    setBusyId(row.id); setError(''); setMessage('')
    try {
      await removeFinancing(row.id)
      removedIds.current.add(row.id); localChanges.current.delete(row.id)
      setRecords(previous => previous.filter(item => item.id !== row.id))
      setMessage('Financiamento excluído.')
      router.refresh()
    } catch { setError('Não foi possível excluir o financiamento.') }
    finally { setBusyId('') }
  }
  function open(row: Position | 'new') { setError(''); setMessage(''); setEditor(row) }
  function recordRow(row: Position) {
    const isPaid = row.amount <= 0
    const overdue = !isPaid && Boolean(row.dueDate && row.dueDate < today)
    return <article key={row.id} data-financing-id={row.id} className="py-4 flex flex-wrap items-start justify-between gap-4 border-b border-white/5 last:border-0">
      <div className="min-w-0 w-full sm:w-auto sm:flex-1"><div className="flex flex-wrap gap-2 items-center"><h3 className="font-medium break-words">{row.name}</h3>{isPaid && <span className="text-[11px] text-emerald-300 bg-emerald-400/10 rounded-md px-2 py-1">Quitado</span>}{overdue && <span className="text-[11px] text-amber-200 bg-amber-400/10 rounded-md px-2 py-1">Parcela vencida</span>}</div><p className="text-xs text-text-muted mt-1">{row.kind === 'installment' ? 'Parcelamento' : 'Financiamento'}</p>{!isPaid && <p className="text-sm text-text-secondary mt-2">{row.remaining > 0 && row.payment > 0 ? `${row.remaining} parcelas de ${money(row.payment)}` : 'Parcelas não informadas'}{row.dueDate ? ` · ${overdue ? 'Venceu' : 'Próxima'} em ${dateLabel(row.dueDate)}` : ''}</p>}{overdue && <p className="text-xs text-amber-200/80 mt-1">Atualize o próximo vencimento para incluir na projeção.</p>}{!isPaid && row.payoff !== null && <p className="text-xs text-text-muted mt-1">Quitação informada: {money(row.payoff)}</p>}</div>
      <div className="w-full sm:w-auto flex items-start justify-between sm:justify-end gap-3"><div className="sm:text-right"><p className="font-semibold whitespace-nowrap">{money(row.amount)}</p><p className="text-[11px] text-text-muted mt-1">Saldo devedor</p></div><div className="flex gap-1"><button type="button" onClick={() => open(row)} disabled={pending} aria-label={`Editar ${row.name}`} className="h-11 w-11 inline-flex items-center justify-center rounded-lg text-text-secondary hover:text-white hover:bg-white/5 disabled:opacity-40"><Pencil size={16}/></button>{!isPaid && <button type="button" onClick={() => { void settle(row) }} disabled={pending} aria-label={`Marcar ${row.name} como quitado`} className="h-11 w-11 inline-flex items-center justify-center rounded-lg text-text-secondary hover:text-emerald-300 hover:bg-emerald-400/10 disabled:opacity-40"><CheckCircle2 size={17}/></button>}<button type="button" onClick={() => { void remove(row) }} disabled={pending} aria-label={`Excluir ${row.name}`} className="h-11 w-11 inline-flex items-center justify-center rounded-lg text-text-secondary hover:text-red-300 hover:bg-red-400/10 disabled:opacity-40"><Trash2 size={16}/></button></div></div>
    </article>
  }

  return <div className="space-y-5">
    <header className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-semibold">Meus financiamentos</h2><p className="text-xs text-text-muted mt-1">Saldos e parcelas mensais informados por você.</p></div><button type="button" onClick={() => open('new')} disabled={pending} className="inline-flex gap-2 items-center bg-accent hover:bg-accent-hover px-4 py-2.5 rounded-xl text-sm font-semibold disabled:opacity-40"><Plus size={17}/>Cadastrar financiamento</button></header>
    {message && <p role="status" className="text-sm text-emerald-300">{message}</p>}{error && <p role="alert" className="text-sm text-red-300">{error}</p>}
    <div className="grid sm:grid-cols-3 gap-3">
      {[{ title: 'Saldo devedor total', value: money(totals.balance), icon: Landmark }, { title: 'Parcelas por mês', value: money(totals.monthlyPayment), icon: Wallet }, { title: 'Financiamentos ativos', value: String(totals.activeCount), icon: CheckCircle2 }].map(({ title, value, icon: Icon }) => <div key={title} className="glass-panel rounded-2xl p-4 sm:p-5"><div className="flex items-center justify-between gap-2 text-xs text-text-secondary"><span>{title}</span><Icon size={17} className="text-accent shrink-0"/></div><p className="text-xl sm:text-2xl font-bold mt-3 break-words">{value}</p></div>)}
    </div>
    <section className="glass-panel rounded-2xl p-4 sm:p-6 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5"><h3 className="font-semibold">{metric === 'amount' ? 'Saldo por financiamento' : 'Parcela mensal por financiamento'}</h3><div role="group" aria-label="Valor do gráfico de financiamentos" className="flex rounded-xl bg-white/5 p-1"><button type="button" onClick={() => setMetric('amount')} aria-pressed={metric === 'amount'} className={`rounded-lg text-xs sm:text-sm px-3 py-2 ${metric === 'amount' ? 'bg-accent/15 text-orange-300' : 'text-text-muted'}`}>Saldo devedor</button><button type="button" onClick={() => setMetric('payment')} aria-pressed={metric === 'payment'} className={`rounded-lg text-xs sm:text-sm px-3 py-2 ${metric === 'payment' ? 'bg-accent/15 text-orange-300' : 'text-text-muted'}`}>Parcela mensal</button></div></div>
      {chartRows.length ? <div className="max-h-[520px] overflow-y-auto" role="img" aria-label={`${metric === 'amount' ? 'Saldos devedores' : 'Parcelas mensais'} de ${chartRows.length} financiamentos informados`}><div style={{ height: Math.max(240, chartRows.length * 54) }}><ResponsiveContainer width="100%" height="100%"><BarChart data={chartRows} layout="vertical" margin={{ top: 4, left: 0, right: 16, bottom: 0 }}><CartesianGrid stroke="#ffffff0b" horizontal={false}/><XAxis type="number" tickFormatter={axisMoney} axisLine={false} tickLine={false} tick={{ fill: '#888', fontSize: 11 }}/><YAxis type="category" dataKey="name" width={124} tickFormatter={value => String(value).length > 19 ? `${String(value).slice(0, 18)}…` : String(value)} axisLine={false} tickLine={false} tick={{ fill: '#aaa', fontSize: 11 }}/><Tooltip cursor={{ fill: '#ffffff04' }} contentStyle={{ background: '#171717', border: '1px solid #ffffff20', borderRadius: 12, color: '#fff', fontSize: 12 }} labelStyle={{ color: '#fff' }} formatter={value => [money(Number(value)), metric === 'amount' ? 'Saldo devedor' : 'Parcela mensal']}/><Bar dataKey={metric} fill={metric === 'amount' ? '#ff6b24' : '#68b7ce'} radius={[0, 5, 5, 0]} maxBarSize={24}/></BarChart></ResponsiveContainer></div></div> : <div className="text-center py-10"><Landmark size={30} className="text-accent mx-auto mb-3"/><p className="text-sm text-text-secondary">{records.length ? 'Nenhum financiamento ativo.' : 'Cadastre seus financiamentos para comparar os valores.'}</p><button type="button" onClick={() => open('new')} disabled={pending} className="inline-flex items-center gap-1.5 text-accent text-sm mt-4 disabled:opacity-40"><Plus size={16}/>Cadastrar financiamento</button></div>}
    </section>
    {active.length > 0 && <section className="glass-panel rounded-2xl px-4 sm:px-6 py-2" aria-label="Financiamentos cadastrados">{active.map(recordRow)}</section>}
    {paid.length > 0 && <details className="glass-panel rounded-2xl px-4 sm:px-6 py-4"><summary className="cursor-pointer text-sm font-medium">Quitados ({paid.length})</summary><div className="mt-2">{paid.map(recordRow)}</div></details>}
    {editor && <FinancingForm key={editor === 'new' ? 'new' : editor.id} initial={editor === 'new' ? undefined : editor} today={today} onClose={() => setEditor(null)} onSave={save}/>}
  </div>
}

function FinancingForm({ initial, today, onClose, onSave }: { initial?: Position; today: string; onClose: () => void; onSave: (input: FinancingInput) => Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  useEffect(() => { const element = dialog.current; element?.showModal(); return () => { element?.close() } }, [])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError('')
    const formElement = event.currentTarget, form = new FormData(formElement)
    const payoffText = String(form.get('payoff') || '').trim()
    const input = { ...(initial ? { id: initial.id } : {}), name: String(form.get('name') || ''), kind: String(form.get('kind')),
      amount: parseCurrency(String(form.get('amount') || '')), payment: parseCurrency(String(form.get('payment') || '')),
      remaining: Number(form.get('remaining')), dueDate: String(form.get('dueDate') || ''), payoff: payoffText ? parseCurrency(payoffText) : null }
    for (const name of ['amount', 'payment', 'payoff'] as const) if (input[name] !== null && !Number.isFinite(input[name])) {
      setError('Informe os valores em reais, como 1.234,56.')
      const field = formElement.elements.namedItem(name)
      if (field instanceof HTMLElement) field.focus()
      return
    }
    const parsed = financingSchema.safeParse(input)
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || 'Confira os valores informados.')
      const field = formElement.elements.namedItem(String(parsed.error.issues[0]?.path[0]))
      if (field instanceof HTMLElement) field.focus()
      return
    }
    setBusy(true)
    try { await onSave(parsed.data) }
    catch { setError('Não foi possível salvar. Confira os valores e tente novamente.') }
    finally { setBusy(false) }
  }
  return <dialog ref={dialog} aria-labelledby="financing-form-title" onCancel={event => { event.preventDefault(); if (!busy) onClose() }} className="fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-xl max-h-[calc(100vh_-_2rem)] overflow-y-auto rounded-2xl border border-white/15 bg-[#101010] text-white p-5 sm:p-6 backdrop:bg-black/80 backdrop:backdrop-blur-sm">
    <div className="flex items-center justify-between gap-3 mb-5"><h2 id="financing-form-title" className="text-xl font-semibold">{initial ? 'Editar financiamento' : 'Cadastrar financiamento'}</h2><button type="button" onClick={onClose} disabled={busy} aria-label="Fechar cadastro de financiamento" className="rounded-lg p-2 text-text-secondary hover:bg-white/5 disabled:opacity-40"><X size={19}/></button></div>
    <form onSubmit={submit} className="space-y-4">
      <label className="block text-sm">Financiamento ou credor<input name="name" autoFocus required maxLength={150} disabled={busy} defaultValue={initial?.name || ''} placeholder="Ex.: Carro · banco" className={`${controlClass} mt-2`}/></label>
      <label className="block text-sm">Tipo<select name="kind" disabled={busy} defaultValue={initial?.kind === 'installment' ? 'installment' : 'loan'} className={`${controlClass} mt-2`}><option value="loan">Financiamento ou empréstimo</option><option value="installment">Parcelamento</option></select></label>
      <div className="grid sm:grid-cols-2 gap-4"><label className="block text-sm">Saldo devedor (R$)<input name="amount" inputMode="decimal" required disabled={busy} defaultValue={initial ? currencyInput(initial.amount) : ''} placeholder="0,00" className={`${controlClass} mt-2`}/></label><label className="block text-sm">Parcela mensal (R$)<input name="payment" inputMode="decimal" required disabled={busy} defaultValue={initial ? currencyInput(initial.payment) : ''} placeholder="0,00" className={`${controlClass} mt-2`}/></label></div>
      <div className="grid sm:grid-cols-2 gap-4"><label className="block text-sm">Parcelas restantes<input name="remaining" type="number" min="1" max="1200" step="1" required disabled={busy} defaultValue={initial?.remaining || ''} className={`${controlClass} mt-2`}/></label><label className="block text-sm">Próximo vencimento<input name="dueDate" type="date" required disabled={busy} defaultValue={initial?.dueDate || today} className={`${controlClass} mt-2`}/></label></div>
      <label className="block text-sm">Valor de quitação (R$) <span className="text-text-muted text-xs">opcional</span><input name="payoff" inputMode="decimal" disabled={busy} defaultValue={initial?.payoff !== null && initial?.payoff !== undefined ? currencyInput(initial.payoff) : ''} placeholder="0,00" className={`${controlClass} mt-2`}/></label>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <div className="flex gap-3 pt-1"><button type="button" onClick={onClose} disabled={busy} className="rounded-xl border border-white/15 px-4 py-3 text-sm text-text-secondary disabled:opacity-40">Cancelar</button><button type="submit" disabled={busy} className="flex-1 bg-accent hover:bg-accent-hover rounded-xl px-4 py-3 text-sm font-semibold disabled:opacity-40">{busy ? 'Salvando…' : 'Salvar financiamento'}</button></div>
    </form>
  </dialog>
}
