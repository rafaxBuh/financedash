const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('node:fs'), path = require('node:path')
function worker() {
  const handlers = {}, deleted = []
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../public/sw.js'),'utf8'),{
    URL, self:{location:{origin:'https://finance.example'},addEventListener:(name,fn)=>handlers[name]=fn,skipWaiting(){},clients:{claim:async()=>{}}},
    caches:{keys:async()=>['financedash-v1','financedash-static-v2','another-app'],delete:async name=>deleted.push(name),match:async()=>null,open:async()=>({put:async()=>{}})},
    fetch:async()=>({ok:true,redirected:false,clone(){return this}})
  })
  return {handlers,deleted}
}
test('private financial pages, APIs and RSC requests are never served from browser cache',()=>{
  const {handlers}=worker()
  for(const endpoint of ['/','/transacoes','/api/auth/session','/?_rsc=abc','/login','/cadastro']) {
    let intercepted=false
    handlers.fetch({request:{method:'GET',url:'https://finance.example'+endpoint},respondWith(){intercepted=true}})
    assert.equal(intercepted,false,endpoint)
  }
})
test('activation removes old finance-page cache without deleting other applications caches',async()=>{
  const {handlers,deleted}=worker();let done
  handlers.activate({waitUntil(promise){done=promise}});await done
  assert.deepEqual(deleted,['financedash-v1'])
})
