const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'), path = require('node:path'), Module = require('node:module'), ts = require('typescript')
const filename = path.resolve(__dirname, '../lib/panorama-data.ts')
const mod = new Module(filename, module)
mod.filename = filename
mod.paths = Module._nodeModulePaths(path.dirname(filename))
mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, filename)
const { parsePanoramaPage, normalizePanoramaTransaction, normalizePanoramaAccount, isCashAccount } = mod.exports
const tx = overrides => ({ id: 'stable-id', account_id: 'account-1', currency: 'BRL', amount: '34.90', type: 'OUTFLOW', value_date: '2026-11-28', status: 'PROCESSED', ...overrides })

test('pagination preserves outer cursor and sync time through supported wrappers', () => {
  const rows = [{ id: 'a' }]
  const parsed = parsePanoramaPage({ data: { transactions: rows }, next_cursor: 'opaque-page-2', last_synced_at: '2026-11-28T10:00:00Z' }, 'transactions')
  assert.deepEqual(parsed, { records: rows, nextCursor: 'opaque-page-2', lastSyncedAt: '2026-11-28T10:00:00Z' })
  assert.equal(parsePanoramaPage({ pagination: { nextCursor: 'next' }, results: rows }, 'accounts').nextCursor, 'next')
})
test('unknown nonempty payloads and malformed lists fail instead of masquerading as an empty ledger', () => {
  assert.throws(() => parsePanoramaPage({ unexpected: [{ id: 'lost' }] }, 'transactions'))
  assert.throws(() => parsePanoramaPage({ transactions: ['invalid'] }, 'transactions'))
  assert.throws(() => parsePanoramaPage({ transactions: [], next_cursor: 2 }, 'transactions'))
  assert.deepEqual(parsePanoramaPage([], 'accounts'), { records: [], nextCursor: null, lastSyncedAt: null })
  assert.deepEqual(parsePanoramaPage({ data: { accounts: [] }, next_cursor: null, total_count: 0 }, 'accounts'), { records: [], nextCursor: null, lastSyncedAt: null })
})
test('transaction currency may come from its known account, but explicit non-BRL currency is never overridden', () => {
  assert.equal(normalizePanoramaTransaction(tx({ currency: undefined }), { 'account-1': 'BRL' }).amount, 34.9)
  assert.equal(normalizePanoramaTransaction(tx({ currency: 'USD' }), { 'account-1': 'BRL' }), null)
  assert.equal(normalizePanoramaTransaction(tx({ currency: undefined }), {}), null)
})
test('pending or unknown direction, invalid money, and impossible dates cannot enter the realized ledger', () => {
  for (const overrides of [{ status: 'PENDING' }, { status: 'UNCATEGORIZED' }, { status: '' }, { status: null }, { type: null }, { type: 'CREDIT' }, { amount: '' }, { amount: null }, { amount: true }, { amount: '12oops' }, { amount: '1.234,56' }, { amount: Infinity }, { value_date: '2026-02-30' }]) {
    assert.equal(normalizePanoramaTransaction(tx(overrides), {}), null, JSON.stringify(overrides))
  }
  const normalized = normalizePanoramaTransaction(tx({ amount: -25, type: 'INFLOW', status: undefined }), {})
  assert.equal(normalized.amount, 25)
  assert.equal(normalized.type, 'income')
})
test('account snapshots preserve negative cash balances and do not treat credit as spendable cash', () => {
  const cash = normalizePanoramaAccount({ id: 'cash', name: 'Conta', currency: 'BRL', category: 'CHECKING_ACCOUNT', balance: { current: '-123.45' } })
  assert.equal(cash.balance, -123.45)
  assert.equal(isCashAccount(cash), true)
  const card = normalizePanoramaAccount({ id: 'card', currency: 'BRL', category: 'CREDIT_CARD', balance: 4000 })
  assert.equal(isCashAccount(card), false)
  assert.equal(isCashAccount({ category: 'UNKNOWN', currency: 'BRL', balance: 100 }), false)
  assert.equal(normalizePanoramaAccount({ currency: 'BRL', balance: 100 }), null)
})
test('missing current balances remain unknown rather than becoming spendable zero or available credit', () => {
  for (const balance of [null, undefined, '', { available: 5000 }, { current: null }, { current: '' }, { current: 'invalid' }]) {
    const account = normalizePanoramaAccount({ id: 'cash', currency: 'BRL', category: 'CHECKING_ACCOUNT', balance })
    assert.equal(account.balance, null)
    assert.equal(isCashAccount(account), false)
  }
  const zero = normalizePanoramaAccount({ id: 'cash', currency: 'BRL', category: 'SAVINGS_ACCOUNT', balance: { current: '0.00' } })
  assert.equal(zero.balance, 0)
  assert.equal(isCashAccount(zero), true)
})
test('a malformed database balance cannot become a spendable position', () => {
  for (const balance of [undefined, NaN, Infinity, -Infinity, '100.00']) {
    assert.equal(isCashAccount({ category: 'CHECKING_ACCOUNT', currency: 'BRL', balance }), false)
  }
  assert.equal(isCashAccount({ category: 'CHECKING_ACCOUNT', currency: 'BRL', balance: -10 }), true)
})
