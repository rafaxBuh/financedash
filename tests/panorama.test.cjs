const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),ts=require('typescript')
const filename=path.resolve(__dirname,'../lib/panorama.ts'),mod=new Module(filename,module)
mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename))
const original=mod.require.bind(mod)
mod.require=name=>name==='server-only'?{}:name==='./db'?{initDB:async()=>{},getDB:()=>async()=>[]}:original(name)
process.env.NEXTAUTH_SECRET='test-only-encryption-key-not-a-production-secret'
mod._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,filename)
const {encryptPanorama,decryptPanorama,validPanoramaState,panoramaFetch,PanoramaProvider,PanoramaSourceError,parsePanoramaToolResult,readPanoramaResource}=mod.exports
test('OAuth tokens are authenticated ciphertext tied to their owning user',()=>{
  const state={tokens:{access_token:'sensitive-access',refresh_token:'sensitive-refresh',token_type:'Bearer'}}
  const encrypted=encryptPanorama(state,'owner-a')
  assert.equal(encrypted.includes('sensitive'),false)
  assert.deepEqual(decryptPanorama(encrypted,'owner-a'),state)
  assert.throws(()=>decryptPanorama(encrypted,'owner-b'))
  const parts=encrypted.split('.');parts[2]=Buffer.from('tampered').toString('base64url')
  assert.throws(()=>decryptPanorama(parts.join('.'),'owner-a'))
})
test('OAuth callbacks require matching browser cookie and unexpired one-time state',()=>{
  assert.equal(validPanoramaState('nonce','nonce','nonce',Date.now()),true)
  assert.equal(validPanoramaState('nonce','other','nonce',Date.now()),false)
  assert.equal(validPanoramaState('nonce','nonce',undefined,Date.now()),false)
  assert.equal(validPanoramaState('nonce','nonce','nonce',Date.now()-601000),false)
  assert.equal(validPanoramaState(undefined,'nonce','nonce',Date.now()),false)
})
test('OAuth network requests and discovery cannot switch to unrelated origins',async()=>{
  await assert.rejects(panoramaFetch('https://attacker.example/token'),/não permitida/)
  const provider=new PanoramaProvider('owner',{})
  await assert.rejects(provider.saveDiscoveryState({authorizationServerUrl:'https://attacker.example'}),/não permitido/)
  assert.throws(()=>provider.redirectToAuthorization(new URL('https://attacker.example/authorize')),/inválido/)
})
test('resource reader accepts structured results and text JSON but rejects tool errors and arbitrary tool names',async()=>{
  assert.deepEqual(parsePanoramaToolResult({structuredContent:{results:[]},content:[{type:'text',text:'ignored'}]}),{results:[]})
  assert.deepEqual(parsePanoramaToolResult({content:[{type:'text',text:'{"results":[{"id":"account"}]}'}]}),{results:[{id:'account'}]})
  assert.throws(()=>parsePanoramaToolResult({isError:true,structuredContent:{results:[]}}),/não conseguiu/)
  assert.throws(()=>parsePanoramaToolResult({content:[{type:'text',text:'private error details'}]}),error=>error.code==='source_error'&&!error.message.includes('private'))
  await assert.rejects(readPanoramaResource('owner','refresh_connection'),/não permitido/)
})
test('provider errors expose only safe rate-limit or source-error codes',()=>{
  for(const text of ['Rate limit exceeded: private details','Too many requests','HTTP 429','rate_limited']) {
    assert.throws(()=>parsePanoramaToolResult({isError:true,content:[{type:'text',text}]}),error=>error instanceof PanoramaSourceError&&error.code==='rate_limit'&&!error.message.includes('private'))
  }
  assert.throws(()=>parsePanoramaToolResult({isError:true,content:[{type:'text',text:'private internal failure'}]}),error=>error instanceof PanoramaSourceError&&error.code==='source_error'&&!error.message.includes('private'))
})
test('resource calls require an explicitly read-only tool and never invoke the mutation tool',async()=>{
  let readOnly=false,closed=0,created=0,connected=0,discovered=0
  const calls=[]
  const fixtureModule=new Module(filename,module)
  fixtureModule.filename=filename;fixtureModule.paths=Module._nodeModulePaths(path.dirname(filename))
  const requireOriginal=fixtureModule.require.bind(fixtureModule)
  const encrypted=encryptPanorama({tokens:{access_token:'test-only-access',token_type:'Bearer'}},'owner')
  fixtureModule.require=name=>{
    if(name==='server-only')return {}
    if(name==='./db')return {initDB:async()=>{},getDB:()=>async parts=>parts.join('').includes('SELECT encrypted_state')?[{encrypted_state:encrypted}]:[]}
    if(name==='@modelcontextprotocol/sdk/client/index.js')return {Client:class {
      constructor(){created++}
      async connect(){connected++}
      async listTools(){discovered++;return {tools:[{name:'open_finance_list_transactions',annotations:{readOnlyHint:readOnly}},{name:'open_finance_list_accounts',annotations:{readOnlyHint:true}},{name:'refresh_connection',annotations:{readOnlyHint:false}}]}}
      async callTool(params){calls.push(params);return {content:[{type:'text',text:'{"results":[]}'}]}}
      async close(){closed++}
    }}
    return requireOriginal(name)
  }
  fixtureModule._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,filename)
  await assert.rejects(fixtureModule.exports.readPanoramaResource('owner','transactions'),/somente leitura/)
  assert.equal(calls.length,0)
  readOnly=true
  assert.deepEqual(await fixtureModule.exports.readPanoramaResource('owner','transactions',{page_size:10}),{results:[]})
  assert.deepEqual(calls,[{name:'open_finance_list_transactions',arguments:{page_size:10}}])
  assert.equal(closed,2)
  await fixtureModule.exports.withPanoramaReader('owner',async read=>{
    assert.deepEqual(await read('accounts',{page_size:10}),{results:[]})
    assert.deepEqual(await read('transactions',{page_size:10,cursor:'page-two'}),{results:[]})
  })
  assert.equal(created,3);assert.equal(connected,3);assert.equal(discovered,3);assert.equal(closed,3)
  assert.deepEqual(calls.slice(1),[{name:'open_finance_list_accounts',arguments:{page_size:10}},{name:'open_finance_list_transactions',arguments:{page_size:10,cursor:'page-two'}}])
})
