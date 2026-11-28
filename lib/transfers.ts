import type { Transaction, TransferStatus } from './types'

export type TransferReason = 'manual_internal' | 'manual_external' | 'verified_owner' | 'shared_reference' | 'owned_account' | 'both_owned' | 'confirmed_pair' | 'possible_pair' | 'ambiguous_pair' | 'none'
export type ClassifiedTransaction<T extends Transaction = Transaction> = T & {
  transferStatus: TransferStatus
  transferReason: TransferReason
  transferPairId: string | null
  transferCandidateIds: string[]
}
const dayMilliseconds = 86400000
const maximumPairDays = 3

export function moneyCents(amount: number): number {
  return Number.isFinite(amount) ? Math.round(amount * 100) : 0
}
function comparableCents(amount: number): number | null {
  const cents = moneyCents(amount)
  return cents > 0 && Number.isSafeInteger(cents) && Math.abs(cents / 100 - amount) < 0.0000001 ? cents : null
}
function day(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const result = Date.parse(`${value}T00:00:00Z`)
  return Number.isFinite(result) && new Date(result).toISOString().slice(0, 10) === value ? result / dayMilliseconds : null
}
function normalized(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}
export function isTransferLike(row: Transaction): boolean {
  if (row.transferLike !== undefined) return row.transferLike
  return /\b(?:pix|ted|doc|transfer|transfers|transferencia|transferencias)\b/.test(normalized(`${row.category} ${row.description}`))
}
function isCompatible(left: Transaction, right: Transaction): boolean {
  if (left.id === right.id || !left.accountId || !right.accountId || left.accountId === right.accountId || left.type === right.type) return false
  if (left.transferOverride === 'external' || right.transferOverride === 'external') return false
  if (!(isTransferLike(left) || left.transferOverride === 'internal') || !(isTransferLike(right) || right.transferOverride === 'internal')) return false
  const leftAmount = comparableCents(left.amount), rightAmount = comparableCents(right.amount)
  const leftDay = day(left.date), rightDay = day(right.date)
  return leftAmount !== null && leftAmount === rightAmount && leftDay !== null && rightDay !== null && Math.abs(leftDay - rightDay) <= maximumPairDays
}
function evidence(left: Transaction, right: Transaction): { score: number; reason: TransferReason } {
  if (left.transferReference && left.transferReference === right.transferReference) return { score: 3, reason: 'shared_reference' }
  if (left.counterpartyAccountId === right.accountId || right.counterpartyAccountId === left.accountId) return { score: 2, reason: 'owned_account' }
  if (left.sameOwner === true && right.sameOwner === true) return { score: 1, reason: 'both_owned' }
  if (left.transferOverride === 'internal' && right.transferOverride === 'internal') return { score: 1, reason: 'confirmed_pair' }
  return { score: 0, reason: 'possible_pair' }
}

/** Classify the complete imported ledger BEFORE an account or date filter is applied. */
export function classifyTransfers<T extends Transaction>(transactions: readonly T[]): ClassifiedTransaction<T>[] {
  const rows: ClassifiedTransaction<T>[] = transactions.map(row => {
    const manualInternal = row.transferOverride === 'internal'
    const verifiedOwner = row.sameOwner === true && isTransferLike(row)
    return { ...row,
      transferStatus: manualInternal || (row.transferOverride !== 'external' && verifiedOwner) ? 'internal' : 'external',
      transferReason: manualInternal ? 'manual_internal' : row.transferOverride === 'external' ? 'manual_external' : verifiedOwner ? 'verified_owner' : 'none',
      transferPairId: null,
      transferCandidateIds: [],
    }
  })
  type Edge = { left: number; right: number; score: number; reason: TransferReason }
  const edges: Edge[] = []
  const buckets = new Map<number, number[]>()
  rows.forEach((row, index) => {
    const amount = comparableCents(row.amount)
    if (amount !== null && row.accountId && row.transferOverride !== 'external' && (isTransferLike(row) || row.transferOverride === 'internal')) {
      const bucket = buckets.get(amount) || []
      bucket.push(index); buckets.set(amount, bucket)
    }
  })
  for (const indices of buckets.values()) for (let index = 0; index < indices.length; index++) for (let other = index + 1; other < indices.length; other++) {
    const left = indices[index], right = indices[other]
    if (!isCompatible(rows[left], rows[right])) continue
    const match = evidence(rows[left], rows[right])
    edges.push({ left, right, ...match })
    rows[left].transferCandidateIds.push(rows[right].id)
    rows[right].transferCandidateIds.push(rows[left].id)
  }
  // Only a unique, mutual strongest edge can remove both legs from economic totals.
  // Repeated values alone are candidates for review and never proof of ownership.
  const strongest = new Map<number, Edge[]>()
  for (const edge of edges.filter(edge => edge.score > 0)) for (const index of [edge.left, edge.right]) {
    const existing = strongest.get(index)
    if (!existing || edge.score > existing[0].score) strongest.set(index, [edge])
    else if (edge.score === existing[0].score) existing.push(edge)
  }
  for (const edge of edges.filter(edge => edge.score > 0)) {
    if (strongest.get(edge.left)?.length !== 1 || strongest.get(edge.right)?.length !== 1 || strongest.get(edge.left)?.[0] !== edge || strongest.get(edge.right)?.[0] !== edge) continue
    const pairId = JSON.stringify([rows[edge.left].id, rows[edge.right].id].sort())
    for (const index of [edge.left, edge.right]) {
      rows[index].transferStatus = 'internal'
      rows[index].transferReason = rows[index].transferOverride === 'internal' ? 'manual_internal' : edge.reason
      rows[index].transferPairId = pairId
    }
  }
  for (const row of rows) if (row.transferStatus === 'external' && row.transferOverride !== 'external' && row.transferCandidateIds.length) {
    row.transferStatus = 'review'
    row.transferReason = row.transferCandidateIds.length === 1 ? 'possible_pair' : 'ambiguous_pair'
  }
  return rows
}

/** One amount for a known pair, or one amount for a confirmed standalone movement. */
export function internalTransferEvents(rows: readonly Transaction[]): { id: string; date: string; amount: number }[] {
  const events = new Map<string, Transaction>()
  for (const row of rows) if (row.transferStatus === 'internal') {
    const id = row.transferPairId || `single:${row.id}`
    const current = events.get(id)
    if (!current || (row.type === 'expense' && current.type !== 'expense') || (row.type === current.type && row.date < current.date)) events.set(id, row)
  }
  return Array.from(events, ([id, row]) => ({ id, date: row.date, amount: moneyCents(row.amount) / 100 }))
}

export function economicTotals(rows: readonly Transaction[]) {
  const total = (type: string, external: boolean) => rows.filter(row => row.type === type && (!external || row.transferStatus !== 'internal')).reduce((sum, row) => sum + moneyCents(row.amount), 0) / 100
  const externalIncome = total('income', true), externalExpense = total('expense', true)
  const grossIncome = total('income', false), grossExpense = total('expense', false)
  const internalRows=rows.filter(row=>row.transferStatus==='internal')
  const internalDirectional=(type:string,unmatched:boolean)=>internalRows.filter(row=>row.type===type && (!unmatched || !row.transferPairId)).reduce((sum,row)=>sum+moneyCents(row.amount),0)/100
  const reconciled=internalTransferEvents(internalRows.filter(row=>Boolean(row.transferPairId)))
  return { externalIncome, externalExpense, net: (moneyCents(externalIncome) - moneyCents(externalExpense)) / 100,
    grossIncome, grossExpense,
    internalTransferred: internalTransferEvents(rows).reduce((sum, event) => sum + moneyCents(event.amount), 0) / 100,
    internalReconciled:reconciled.reduce((sum,event)=>sum+moneyCents(event.amount),0)/100,
    internalIncome:internalDirectional('income',false),internalExpense:internalDirectional('expense',false),
    internalUnpairedIncome:internalDirectional('income',true),internalUnpairedExpense:internalDirectional('expense',true),
    internalUnmatchedCount:internalRows.filter(row=>!row.transferPairId).length,
    reviewCount: rows.filter(row => row.transferStatus === 'review').length,
    internalCount: rows.filter(row => row.transferStatus === 'internal').length,
  }
}
