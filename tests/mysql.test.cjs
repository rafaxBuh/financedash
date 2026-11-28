const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'), path = require('node:path'), Module = require('node:module'), ts = require('typescript')
function load(execute) {
  const filename=path.resolve(__dirname,'../lib/db.ts')
  const source=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText
  const mod=new Module(filename,module);mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename))
  const original=mod.require.bind(mod)
  let options
  mod.require=name=>name==='mysql2/promise'?{createPool:config=>{options=config;return {execute}}}:original(name)
  Object.assign(process.env,{DB_HOST:'127.0.0.1',DB_USER:'test',DB_PASSWORD:'test-only',DB_NAME:'finance_test'})
  mod._compile(source,filename)
  return {...mod.exports,options:()=>options}
}
test('untrusted values are bound parameters, including quotes and SQL fragments',async()=>{
  let actual
  const db=load(async(query,values)=>{actual={query,values};return [[{id:'owned'}]]})
  const input="x' OR 1=1 --"
  const rows=await db.getDB()`SELECT id FROM transactions WHERE description=${input} AND user_id=${'owner'}`
  assert.equal(actual.query,'SELECT id FROM transactions WHERE description=? AND user_id=?')
  assert.deepEqual(actual.values,[input,'owner']); assert.equal(rows[0].id,'owned')
  assert.equal(db.options().multipleStatements,false)
})
test('mutation results expose affected rows independently of select row count',async()=>{
  const db=load(async()=>[{affectedRows:0}])
  const rows=await db.getDB()`UPDATE transactions SET deleted=TRUE WHERE id=${'missing'}`
  assert.equal(rows.length,0);assert.equal(rows.affectedRows,0)
  assert.deepEqual(db.options().flags,['-FOUND_ROWS'])
})
test('database errors are propagated instead of presenting an empty ledger',async()=>{
  const db=load(async()=>{throw Error('database unavailable')})
  await assert.rejects(db.getDB()`SELECT id FROM users`,/database unavailable/)
})
test('initialization retries after failure and shares concurrent initialization',async()=>{
  let calls=0,fail=true
  const db=load(async()=>{calls++;if(fail)throw Error('temporary');return [{affectedRows:1}]})
  await assert.rejects(db.initDB(),/temporary/);fail=false
  const one=db.initDB(),two=db.initDB();assert.equal(one,two);await one
  const count=calls;await db.initDB();assert.equal(calls,count)
})
