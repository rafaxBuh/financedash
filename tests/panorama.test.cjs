const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),ts=require('typescript')
const filename=path.resolve(__dirname,'../lib/panorama.ts'),mod=new Module(filename,module)
mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename))
const original=mod.require.bind(mod)
mod.require=name=>name==='server-only'?{}:name==='./db'?{initDB:async()=>{},getDB:()=>async()=>[]}:original(name)
process.env.NEXTAUTH_SECRET='test-only-encryption-key-not-a-production-secret'
mod._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,filename)
const {encryptPanorama,decryptPanorama,validPanoramaState,panoramaFetch,PanoramaProvider}=mod.exports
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
