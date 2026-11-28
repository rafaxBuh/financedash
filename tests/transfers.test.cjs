const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),ts=require('typescript')
const filename=path.resolve(__dirname,'../lib/transfers.ts')
const mod=new Module(filename,module)
mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename))
mod._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2017}}).outputText,filename)
const {classifyTransfers,economicTotals,internalTransferEvents}=mod.exports
const tx=(id,accountId,type,extra={})=>({id,accountId,type,amount:100,date:'2026-11-27',description:'Pix',category:'Transferências',createdAt:'2026-11-27',...extra})

test('a shared reference links opposite cash legs once without deleting either statement row',()=>{
  const rows=[tx('out','a','expense',{transferReference:'opaque-reference'}),tx('in','b','income',{transferReference:'opaque-reference'})]
  const result=classifyTransfers(rows)
  assert.deepEqual(result.map(row=>row.transferStatus),['internal','internal'])
  assert.equal(result[0].transferPairId,result[1].transferPairId)
  assert.equal(economicTotals(result).internalTransferred,100)
  assert.equal(economicTotals(result).externalIncome,0)
  assert.equal(result.length,2);assert.equal(rows[0].transferStatus,undefined)
})
test('equal amount and date alone never remove a genuine receipt',()=>{
  const transfers=classifyTransfers([tx('out','a','expense'),tx('salary','b','income')])
  assert.deepEqual(transfers.map(row=>row.transferStatus),['review','review'])
  assert.equal(economicTotals(transfers).externalIncome,100)
  const nonTransfers=classifyTransfers([tx('shop','a','expense',{category:'Compras',description:'Compra',transferLike:false}),tx('salary','b','income',{category:'Salário',description:'Salário',transferLike:false})])
  assert.deepEqual(nonTransfers.map(row=>row.transferStatus),['external','external'])
})
test('a known counterparty account or verified own holder supplies evidence, generic names do not',()=>{
  const account=classifyTransfers([tx('out','a','expense',{counterpartyAccountId:'b'}),tx('in','b','income')])
  assert.equal(account[0].transferStatus,'internal');assert.equal(account[1].transferStatus,'internal')
  const owner=classifyTransfers([tx('out','a','expense',{sameOwner:true}),tx('in','b','income',{sameOwner:true})])
  assert.equal(owner[0].transferPairId,owner[1].transferPairId)
  assert.equal(economicTotals(owner).internalTransferred,100)
  const unknown=classifyTransfers([tx('out','a','expense',{description:'Pix para João Silva'}),tx('in','b','income',{description:'Pix de João Silva'})])
  assert.equal(unknown.some(row=>row.transferStatus==='internal'),false)
})
test('verified holder singleton is internal even if the other own account is outside the connected set',()=>{
  const result=classifyTransfers([tx('own','a','income',{sameOwner:true,transferLike:true})])
  assert.equal(result[0].transferStatus,'internal');assert.equal(result[0].transferPairId,null)
  assert.equal(economicTotals(result).externalIncome,0);assert.equal(economicTotals(result).internalTransferred,100)
  const nonTransfer=classifyTransfers([tx('loan','a','income',{sameOwner:true,transferLike:false})])
  assert.equal(nonTransfer[0].transferStatus,'external')
})
test('same-account reversals, distant dates and unequal cents are not auto-paired',()=>{
  for(const change of [{accountId:'a'},{date:'2026-12-01'},{amount:100.01}]) {
    const result=classifyTransfers([tx('out','a','expense',{transferReference:'ref'}),tx('in','b','income',{transferReference:'ref',...change})])
    assert.equal(result.some(row=>row.transferStatus==='internal'),false,JSON.stringify(change))
  }
  const cents=classifyTransfers([tx('out','a','expense',{amount:0.29,transferReference:'cents'}),tx('in','b','income',{amount:0.29,transferReference:'cents'})])
  assert.equal(economicTotals(cents).internalTransferred,0.29)
})
test('ambiguous repeated transfers require review rather than arbitrary greedy pairing',()=>{
  const result=classifyTransfers([tx('out','a','expense',{transferReference:'same'}),tx('in1','b','income',{transferReference:'same'}),tx('in2','c','income',{transferReference:'same'})])
  assert.equal(result.some(row=>row.transferPairId),false)
  assert.equal(result.some(row=>row.transferStatus==='internal'),false)
  assert.equal(economicTotals(result).externalIncome,200)
})
test('explicit external override blocks automatic matching and manual internal override is preserved',()=>{
  const rows=classifyTransfers([tx('out','a','expense',{transferReference:'same',transferOverride:'external'}),tx('in','b','income',{transferReference:'same'})])
  assert.equal(rows[0].transferStatus,'external');assert.equal(rows[1].transferStatus,'external')
  assert.equal(economicTotals(rows).externalIncome,100)
  const manual=classifyTransfers([tx('manual','a','income',{transferOverride:'internal',transferLike:false})])
  assert.equal(manual[0].transferStatus,'internal');assert.equal(manual[0].transferReason,'manual_internal')
})
test('a period containing one matched leg still excludes it and counts one internal event',()=>{
  const all=classifyTransfers([tx('out','a','expense',{date:'2026-11-26',transferReference:'boundary'}),tx('in','b','income',{date:'2026-11-27',transferReference:'boundary'})])
  const selected=all.filter(row=>row.date==='2026-11-27')
  assert.equal(economicTotals(selected).externalIncome,0)
  assert.deepEqual(internalTransferEvents(selected).map(event=>({date:event.date,amount:event.amount})),[{date:'2026-11-27',amount:100}])
})
test('ambiguous repeated verified-own legs expose directional amounts instead of claiming a reconciled volume',()=>{
  const result=classifyTransfers([
    tx('out1','a','expense',{sameOwner:true}),tx('out2','a','expense',{sameOwner:true}),
    tx('in1','b','income',{sameOwner:true}),tx('in2','b','income',{sameOwner:true}),
  ])
  const totals=economicTotals(result)
  assert.equal(totals.externalIncome,0)
  assert.equal(totals.internalReconciled,0)
  assert.equal(totals.internalIncome,200);assert.equal(totals.internalExpense,200)
  assert.equal(totals.internalUnpairedIncome,200);assert.equal(totals.internalUnpairedExpense,200)
  assert.equal(totals.internalUnmatchedCount,4)
})
test('reconciled volume counts a known pair once and separates verified singleton directions',()=>{
  const result=classifyTransfers([
    tx('out','a','expense',{transferReference:'paired'}),tx('in','b','income',{transferReference:'paired'}),
    tx('single','a','income',{sameOwner:true,amount:30}),
  ])
  const totals=economicTotals(result)
  assert.equal(totals.internalReconciled,100)
  assert.equal(totals.internalIncome,130);assert.equal(totals.internalExpense,100)
  assert.equal(totals.internalUnpairedIncome,30);assert.equal(totals.internalUnpairedExpense,0)
  assert.equal(totals.internalUnmatchedCount,1)
})
