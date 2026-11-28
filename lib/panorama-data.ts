export type PanoramaResource = 'connections' | 'accounts' | 'owners' | 'transactions' | 'bills'
export interface PanoramaPage {
  records: Record<string, unknown>[]
  nextCursor: string | null
  lastSyncedAt: string | null
}
export interface PanoramaTransaction {
  id: string
  description: string
  amount: number
  type: 'income' | 'expense'
  category: string
  date: string
  accountId: string | null
}
export interface PanoramaAccount {
  id: string
  name: string
  currency: string
  balance: number | null
  category: string
  updatedAt: string | null
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}
function identifier(value: unknown): string | null {
  const result = text(value)
  return result && result.length <= 191 ? result : null
}
function numeric(value: unknown): number | null {
  // Belvo may serialize decimals as JSON strings; never accept blank strings,
  // locale formatting, booleans, null, or partially numeric text as money.
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(value))) return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}
function dateOnly(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null
}
function timestamp(value: unknown): string | null {
  const result = text(value)
  return result && !Number.isNaN(Date.parse(result)) ? result : null
}
function metadata(value: Record<string, unknown>, first: string, second: string): unknown {
  if (Object.prototype.hasOwnProperty.call(value, first)) return value[first]
  if (Object.prototype.hasOwnProperty.call(value, second)) return value[second]
  const pagination = value.pagination
  return object(pagination) ? metadata(pagination, first, second) : undefined
}

export function parsePanoramaPage(payload: unknown, resource: PanoramaResource): PanoramaPage {
  let next: unknown, synced: unknown
  function records(value: unknown, depth: number): Record<string, unknown>[] {
    if (depth > 6) throw new Error('Resposta da Belvo com estrutura não suportada.')
    if (Array.isArray(value)) {
      if (!value.every(object)) throw new Error('Registros inválidos na resposta da Belvo.')
      return value
    }
    if (!object(value)) throw new Error('Resposta da Belvo com estrutura não suportada.')
    if (next === undefined) next = metadata(value, 'next_cursor', 'nextCursor')
    if (synced === undefined) synced = metadata(value, 'last_synced_at', 'lastSyncedAt')
    // Prefer the requested resource rather than selecting an unrelated array.
    for (const key of [resource, 'data', 'results', 'items', 'records']) {
      if (Object.prototype.hasOwnProperty.call(value, key)) return records(value[key], depth + 1)
    }
    if (!Object.keys(value).length) return []
    throw new Error('Resposta da Belvo sem lista de registros reconhecida.')
  }
  const rows = records(payload, 0)
  if (next !== undefined && next !== null && typeof next !== 'string') throw new Error('Cursor de paginação inválido na resposta da Belvo.')
  if (synced !== undefined && synced !== null && typeof synced !== 'string') throw new Error('Data de sincronização inválida na resposta da Belvo.')
  return { records: rows, nextCursor: text(next), lastSyncedAt: timestamp(synced) }
}

export function normalizePanoramaTransaction(raw: Record<string, unknown>, accountCurrencies: Record<string, string>): PanoramaTransaction | null {
  const id = identifier(raw.id) ?? identifier(raw.transaction_id)
  const account = object(raw.account) ? raw.account : null
  const accountId = identifier(raw.account_id) ?? identifier(account?.id)
  const suppliedCurrency = text(raw.currency)
  const currency = suppliedCurrency ?? (accountId ? accountCurrencies[accountId] : undefined)
  const amount = numeric(raw.amount)
  const date = dateOnly(raw.value_date) ?? dateOnly(raw.date) ?? dateOnly(raw.accounting_date)
  // Missing status is allowed only because some MCP projections omit that field.
  // An explicit null/unknown status cannot be treated as a processed movement.
  if (raw.status !== undefined && raw.status !== 'PROCESSED') return null
  if (!id || currency !== 'BRL' || amount === null || Math.abs(amount) > 999999999 || !date) return null
  if (raw.type !== 'INFLOW' && raw.type !== 'OUTFLOW') return null
  return {
    id,
    description: (text(raw.description) ?? 'Movimentação Belvo').slice(0, 255),
    amount: Math.abs(amount),
    type: raw.type === 'INFLOW' ? 'income' : 'expense',
    category: (text(raw.category) ?? 'Outros').slice(0, 100),
    date,
    accountId,
  }
}

export function normalizePanoramaAccount(raw: Record<string, unknown>): PanoramaAccount | null {
  const id = identifier(raw.id) ?? identifier(raw.account_id)
  const currency = text(raw.currency)
  if (!id || !currency || !/^[A-Z]{3}$/.test(currency)) return null
  const category = text(raw.category) ?? ''
  const balance = object(raw.balance) ? numeric(raw.balance.current) : numeric(raw.balance)
  return {
    id,
    name: (text(raw.name) ?? text(raw.display_name) ?? 'Conta Belvo').slice(0, 150),
    currency,
    balance: balance !== null && Math.abs(balance) <= 999999999 ? balance : null,
    category,
    updatedAt: timestamp(raw.collected_at) ?? timestamp(raw.last_synced_at) ?? timestamp(raw.updated_at),
  }
}

export function isCashAccount(account: Pick<PanoramaAccount, 'category' | 'currency' | 'balance'>): boolean {
  return account.currency === 'BRL' && typeof account.balance === 'number' && Number.isFinite(account.balance) && ['CHECKING_ACCOUNT', 'SAVINGS_ACCOUNT'].includes(account.category)
}
