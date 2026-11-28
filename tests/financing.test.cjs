const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),ts=require('typescript')
const root=path.resolve(__dirname,'..')
function compile(filename,mocks={}) {
  const mod=new Module(filename,module)
  mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename))
  const original=mod.require.bind(mod)
  mod.require=name=>Object.prototype.hasOwnProperty.call(mocks,name)?mocks[name]:original(name)
  mod._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2017,esModuleInterop:true}}).outputText,filename)
  return mod.exports
}
const financing=compile(path.join(root,'lib/financing.ts'))
const input=(extra={})=>({name:'Financiamento do carro',kind:'loan',amount:12000.50,payment:550.25,remaining:24,dueDate:'2026-12-15',payoff:null,...extra})
const position=(id,extra={})=>({id,name:id,kind:'loan',amount:1000,payment:100,remaining:12,dueDate:'2026-12-15',payoff:null,limit:0,updatedAt:'2026-11-28T00:00:00Z',source:'manual',...extra})

test('financing accepts independent current debt and nominal remaining payments without inventing a payoff quote',()=>{
  const record=financing.financingSchema.parse(input({name:'  Carro  ',amount:10000,payment:650,remaining:24,payoff:null}))
  assert.equal(record.name,'Carro');assert.equal(record.amount,10000)
  assert.equal(record.payment*record.remaining,15600);assert.equal(record.payoff,null)
  assert.equal(financing.financingSchema.parse(input({dueDate:'2028-02-29'})).dueDate,'2028-02-29')
})

test('invalid money, incomplete active loans and impossible calendar dates cannot be persisted',()=>{
  for(const extra of [{name:''},{kind:'account'},{amount:0},{amount:-1},{amount:Infinity},{amount:NaN},{amount:999999999.01},{payment:0},{payment:1.001},{remaining:0},{remaining:2.5},{remaining:1201},{dueDate:'2026-02-29'},{dueDate:'2026-04-31'},{dueDate:'0001-01-01'},{payoff:-1},{payoff:1.005},{id:'bank:cash'}]) {
    assert.equal(financing.financingSchema.safeParse(input(extra)).success,false,JSON.stringify(extra))
  }
})

test('invalid monetary and form types produce Portuguese validation messages',()=>{
  for(const field of ['amount','payment','payoff'])for(const value of [NaN,Infinity,'inválido']) {
    const parsed=financing.financingSchema.safeParse(input({[field]:value}))
    assert.equal(parsed.success,false)
    assert.match(parsed.error.issues[0].message,/^Informe um valor/)
    assert.doesNotMatch(parsed.error.issues[0].message,/Invalid|expected|received|number/)
  }
  for(const [extra,message] of [[{remaining:NaN},/^Informe um número/],[{dueDate:null},/^Informe uma data válida/],[{kind:'account'},/^Selecione o tipo/],[{name:123},/^Informe o nome/]]) {
    const parsed=financing.financingSchema.safeParse(input(extra))
    assert.equal(parsed.success,false);assert.match(parsed.error.issues[0].message,message)
  }
})

test('summary uses entered cent amounts, excludes other account types and keeps paid records out of active debt',()=>{
  const rows=[position('car',{amount:0.1,payment:0.1,remaining:3}),position('bike',{kind:'installment',amount:0.2,payment:0.2,remaining:2}),position('paid',{amount:0,payment:0,remaining:0}),position('cash',{kind:'account',amount:9999}),position('card',{kind:'card',amount:9999}),position('bank',{source:'belvo',amount:9999})]
  const totals=financing.summarizeFinancings(rows)
  assert.deepEqual(totals,{activeCount:2,paidCount:1,balance:0.3,monthlyPayment:0.3,scheduledTotal:0.7})
  assert.equal(rows.length,6)
})

const result=(rows=[],affectedRows=0)=>Object.assign(rows,{affectedRows})
function fixture(seed=[],session={user:{id:'owner-a'}}) {
  const records=new Map(seed.map(row=>[row.id,{profile:'unassigned',creditLimit:0,updatedAt:'2026-11-28 12:00:00',...row}]))
  const writes=[],revalidated=[]
  const owned=(id,uid)=>{const row=records.get(id);return row&&row.user_id===uid&&['loan','installment'].includes(row.kind)?row:null}
  const sql=async(parts,...values)=>{
    const query=parts.join('?').replace(/\s+/g,' ').trim()
    if(query.startsWith('SELECT')) {
      assert.match(query,/WHERE id=\? AND user_id=\? AND kind IN \('loan','installment'\)/)
      const row=owned(values[0],values[1])
      return result(row?[{...row}]:[])
    }
    if(query.startsWith('INSERT INTO finance_positions')) {
      const [id,user_id,name,kind,profile,amount,creditLimit,payment,remaining,payoff,dueDate]=values
      records.set(id,{id,user_id,name,kind,profile,amount,creditLimit,payment,remaining,payoff,dueDate,updatedAt:'2026-11-28 12:00:00'})
      writes.push(query);return result([],1)
    }
    if(query.startsWith('UPDATE finance_positions')) {
      assert.match(query,/WHERE id=\? AND user_id=\? AND kind IN \('loan','installment'\)/)
      const normal=query.includes('SET name=')
      const id=values[normal?7:0],uid=values[normal?8:1],row=owned(id,uid)
      if(!row)return result()
      if(normal) {
        const [name,kind,amount,payment,remaining,payoff,dueDate]=values
        Object.assign(row,{name,kind,amount,payment,remaining,payoff,dueDate})
      } else Object.assign(row,{amount:0,payment:0,remaining:0,payoff:0,dueDate:null})
      writes.push(query);return result([],1)
    }
    if(query.startsWith('DELETE FROM finance_positions')) {
      assert.match(query,/WHERE id=\? AND user_id=\? AND kind IN \('loan','installment'\)/)
      const row=owned(values[0],values[1]);if(!row)return result()
      records.delete(values[0]);writes.push(query);return result([],1)
    }
    throw Error('Unexpected financing query')
  }
  const actions=compile(path.join(root,'app/finance-actions.ts'),{
    'next-auth':{getServerSession:async()=>session},'next/cache':{revalidatePath:value=>revalidated.push(value)},
    '@/lib/auth':{authOptions:{}},'@/lib/db':{getDB:()=>sql},'@/lib/finance-db':{initFinanceDB:async()=>{}},'@/lib/financing':financing,
  })
  return {actions,records,writes,revalidated}
}

test('create returns the persisted manual position and editing it keeps its identity and legacy fields',async()=>{
  const db=fixture()
  const created=await db.actions.saveFinancing(input())
  assert.equal(db.records.size,1);assert.equal(created.amount,12000.50);assert.equal(created.source,'manual')
  assert.equal(created.dueDate,'2026-12-15');assert.equal(created.payoff,null)
  const stored=db.records.get(created.id)
  assert.equal(stored.user_id,'owner-a');stored.profile='PJ';stored.creditLimit=137
  const edited=await db.actions.saveFinancing(input({id:created.id,name:'Carro atualizado',amount:11000.10,remaining:22}))
  assert.equal(db.records.size,1);assert.equal(edited.id,created.id);assert.equal(edited.name,'Carro atualizado')
  assert.equal(stored.profile,'PJ');assert.equal(stored.creditLimit,137)
  assert.equal(db.revalidated.length,2)
})

test('another tenant, bank account or card cannot be edited, settled or removed through financing actions',async()=>{
  const db=fixture([position('foreign',{user_id:'owner-b'}),position('cash',{user_id:'owner-a',kind:'account'}),position('card',{user_id:'owner-a',kind:'card'})])
  for(const id of ['foreign','cash','card','missing','bank:cash']) {
    await assert.rejects(db.actions.saveFinancing(input({id})))
    await assert.rejects(db.actions.finishFinancing(id))
    await assert.rejects(db.actions.removeFinancing(id))
  }
  assert.equal(db.writes.length,0);assert.equal(db.records.size,3)
  assert.equal(db.records.get('foreign').amount,1000)
})

test('settlement clears only the owned obligation; it can later be reactivated or removed',async()=>{
  const db=fixture([position('mine',{user_id:'owner-a'}),position('other',{user_id:'owner-b'})])
  await db.actions.finishFinancing('mine')
  const paid=db.records.get('mine')
  assert.equal(paid.amount,0);assert.equal(paid.payment,0);assert.equal(paid.remaining,0);assert.equal(paid.dueDate,null);assert.equal(paid.payoff,0)
  assert.equal(db.records.get('other').amount,1000)
  const active=await db.actions.saveFinancing(input({id:'mine',amount:500,payment:100,remaining:5}))
  assert.equal(active.amount,500);assert.equal(active.remaining,5)
  await db.actions.removeFinancing('mine')
  assert.equal(db.records.has('mine'),false);assert.equal(db.records.has('other'),true)
})

test('missing session identity and invalid input cause no financial writes',async()=>{
  for(const session of [null,{user:{}},{user:{id:''}}]) {
    const db=fixture([],session)
    await assert.rejects(db.actions.saveFinancing(input()),/Entre novamente/)
    assert.equal(db.writes.length,0)
  }
  const db=fixture()
  await assert.rejects(db.actions.saveFinancing(input({remaining:0})))
  assert.equal(db.writes.length,0)
})
