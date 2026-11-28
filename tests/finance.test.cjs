const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const ts = require('typescript')
const filename = path.resolve(__dirname, '../lib/finance.ts')
const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2017 } }).outputText
const mod = new Module(filename, module)
mod.filename = filename
mod.paths = Module._nodeModulePaths(path.dirname(filename))
const transferFilename = path.resolve(__dirname, '../lib/transfers.ts')
const transferModule = new Module(transferFilename, module)
transferModule.filename = transferFilename
transferModule.paths = Module._nodeModulePaths(path.dirname(transferFilename))
transferModule._compile(ts.transpileModule(fs.readFileSync(transferFilename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2017 } }).outputText, transferFilename)
const originalRequire=mod.require.bind(mod)
mod.require=name=>name==='./transfers'?transferModule.exports:originalRequire(name)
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

const bankTx=(id,accountId,date,amount,type,extra={})=>({...tx(id,date,amount,type),accountId,category:'Transferências',transferLike:true,...extra})
test('economic income and expenses exclude own transfers while ledger and cash balance remain intact',()=>{
  const rows=[
    bankTx('own-out','a',today,100,'expense',{transferReference:'ref-1'}),
    bankTx('own-in','b',today,100,'income',{transferReference:'ref-1'}),
    bankTx('customer','a',today,300,'income'),
    bankTx('food','a',today,30,'expense',{category:'Alimentação',transferLike:false}),
  ]
  const result=analyze(rows,[],[],today,30)
  assert.equal(result.externalIncome,300);assert.equal(result.externalExpense,30)
  assert.equal(result.net,270);assert.equal(result.balance,270)
  assert.equal(result.grossIncome,400);assert.equal(result.grossExpense,130)
  assert.equal(result.internalTransferred,100);assert.equal(result.period.length,4)
  assert.deepEqual(result.categories,[{name:'Alimentação',value:30}])
  assert.equal(result.daily.at(-1).Entradas,300);assert.equal(result.daily.at(-1).Saídas,30)
  assert.equal(result.daily.at(-1).Transferências,100)
})
test('classification precedes both the period boundary and a single-account view',()=>{
  const rows=[
    bankTx('out','a','2026-10-28',100,'expense',{transferReference:'cross-boundary'}),
    bankTx('in','b','2026-10-29',100,'income',{transferReference:'cross-boundary'}),
  ]
  const result=analyze(rows,[],[],today,30,7,{accountId:'b'})
  assert.equal(result.period.length,1);assert.equal(result.period[0].transferStatus,'internal')
  assert.equal(result.externalIncome,0);assert.equal(result.grossIncome,100)
  assert.equal(result.balance,100);assert.equal(result.internalTransferred,100)
  assert.equal(result.daily.reduce((sum,row)=>sum+row.Transferências,0),100)
})
test('potential matches remain in economic totals until there is ownership or reference evidence',()=>{
  const rows=[bankTx('payment','a',today,500,'expense'),bankTx('receipt','b',today,500,'income')]
  const result=analyze(rows,[],[],today,30)
  assert.equal(result.externalIncome,500);assert.equal(result.externalExpense,500)
  assert.equal(result.internalTransferred,0);assert.equal(result.reviewCount,2)
})
test('account filter uses its bank balance and does not attribute unlinked commitments to that account',()=>{
  const positions=[{...position('account',100),id:'bank:a',source:'belvo'},{...position('account',900),id:'bank:b',source:'belvo'},position('loan',1000,100,today)]
  const result=analyze([], [{id:'r',description:'rent',amount:50,type:'expense',active:true,frequency:'monthly',nextDate:today}],positions,today,30,14,{accountId:'a'})
  assert.equal(result.balance,100);assert.equal(result.upcoming.length,0)
  assert.equal(result.projection.length,14);assert.equal(result.available,100)
})
test('bank-loan proceeds and investment redemptions remain external cash receipts, not inferred earned income',()=>{
  const result=analyze([
    bankTx('loan','a',today,1000,'income',{category:'Empréstimos',transferLike:false}),
    bankTx('redemption','a',today,200,'income',{category:'Investimentos',transferLike:false}),
  ],[],[],today,30)
  assert.equal(result.externalIncome,1200);assert.equal(result.internalTransferred,0)
})
test('cent arithmetic keeps balances, cash volume and projections exact',()=>{
  const result=analyze([tx('one',today,0.1,'income'),tx('two',today,0.2,'income'),tx('tomorrow','2026-11-28',0.3)],[],[],today,30)
  assert.equal(result.balance,0.3);assert.equal(result.externalIncome,0.3)
  assert.equal(result.daily.at(-1).Movimentação,0.3)
  assert.equal(result.projection[1].saldo,0)
})
