const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const ts = require('typescript')
const filename = path.resolve(__dirname, '../lib/finance.ts')
const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const mod = new Module(filename, module)
mod.filename = filename
mod.paths = Module._nodeModulePaths(path.dirname(filename))
mod._compile(compiled, filename)
const { analyze, forecast } = mod.exports
const today = '2026-11-27'
const tx = (id, date, amount, type = 'expense') => ({ id, date, amount, type, description: id, category: 'Outros', profile: 'PF', createdAt: today })
const position = (kind, amount, payment = 0, dueDate = null) => ({ id: kind, kind, name: kind, amount, payment, dueDate, remaining: 3, limit: 1000, profile: 'PF', payoff: null, updatedAt: today })
test('rolling period excludes future and old rows, while month-independent balance includes history', () => {
  const result = analyze([tx('old', '2026-01-01', 1000, 'income'), tx('now', today, 100), tx('future', '2026-11-28', 200)], [], [], today, 30)
  assert.equal(result.period.length, 1)
  assert.equal(result.balance, 900)
  assert.equal(result.projection[1].saldo, 700)
})
test('informed account snapshot replaces ledger balance without adding future income early', () => {
  const result = analyze([tx('income', '2026-11-28', 1000, 'income')], [], [position('account', 500)], today, 30)
  assert.equal(result.balance, 500)
  assert.equal(result.available, 500)
  assert.equal(result.projection[1].saldo, 1500)
})
test('daily recurrence expands across seven days and respects end date', () => {
  const rows = forecast([], [{ id: 'r', description: 'daily', amount: 10, type: 'expense', active: true, frequency: 'daily', nextDate: '2026-11-26', endDate: '2026-11-29' }], [], today)
  assert.deepEqual(rows.map(r => r.date), ['2026-11-27', '2026-11-28', '2026-11-29'])
})
test('seven-day boundary includes day six and excludes day seven; installments use payment rather than debt', () => {
  const rows = forecast([tx('inside', '2026-12-03', 1), tx('outside', '2026-12-04', 1)], [], [position('loan', 10000, 200, '2026-11-29')], today)
  assert.equal(rows.length, 2)
  assert.equal(rows.find(r => r.id === 'loan').amount, 200)
})
test('projected shortfall clamps spending margin to zero', () => {
  const result = analyze([], [], [position('account', 50), position('card', 500, 100, today)], today, 30)
  assert.equal(result.available, 0)
  assert.equal(result.projection[0].saldo, -50)
})
test('empty data produces finite zero values and seven projection points', () => {
  const result = analyze([], [], [], today, 90)
  assert.equal(result.balance, 0); assert.equal(result.available, 0)
  assert.equal(result.projection.length, 7); assert.equal(result.daily.length, 90)
})
test('bank snapshots replace manual balances and ledger totals rather than double counting them', () => {
  const bank={...position('account',500),id:'bank',source:'belvo'}
  const manual={...position('account',600),id:'manual'}
  const result=analyze([tx('historical','2026-11-01',700,'income')],[],[bank,manual],today,30)
  assert.equal(result.balance,500)
  assert.match(result.balanceSource,/bancário/)
})

test('selectable forecast horizons include the last day and exclude the next, independently of history', () => {
  for (const [days, last, outside] of [[7,'2026-12-03','2026-12-04'],[14,'2026-12-10','2026-12-11'],[21,'2026-12-17','2026-12-18'],[30,'2026-12-26','2026-12-27']]) {
    const result = analyze([tx('inside', last, 100), tx('outside', outside, 900)], [], [position('account', 500)], today, 90, days)
    assert.equal(result.projection.length, days)
    assert.equal(result.daily.length, 90)
    assert.equal(result.projection.at(-1).date, last)
    assert.equal(result.projection.at(-1).saldo, 400)
    assert.equal(result.available, 400)
    assert.deepEqual(result.upcoming.map(r => r.id), ['inside'])
  }
})
