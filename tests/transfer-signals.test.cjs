const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),ts=require('typescript'),crypto=require('node:crypto')
const filename=path.resolve(__dirname,'../lib/transfer-signals.ts')
const mod=new Module(filename,module)
mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename))
mod._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2017}}).outputText,filename)
const {buildPanoramaTransferSignals}=mod.exports
const hash=value=>crypto.createHmac('sha256','test-only-key').update(value).digest('hex')
function cpf(base) {
  let number=base
  for(const size of [9,10]){const remainder=number.split('').reduce((sum,value,index)=>sum+Number(value)*(size+1-index),0)%11;number+=remainder<2?0:11-remainder}
  return number
}
function cnpj(base) {
  let number=base
  for(const weights of [[5,4,3,2,9,8,7,6,5,4,3,2],[6,5,4,3,2,9,8,7,6,5,4,3,2]]){const remainder=number.split('').reduce((sum,value,index)=>sum+Number(value)*weights[index],0)%11;number+=remainder<2?0:11-remainder}
  return number
}
const ownDocument=cpf('283651479'),otherDocument=cpf('496372815')
const accounts=[
  {account_id:'inter',category:'CHECKING_ACCOUNT',currency:'BRL',agency:'0001',number:'12345678',check_digit:'9',public_identification_value:'0001/12345678',institution:{name:'ofbancointer_br_retail'}},
  {account_id:'nu',category:'CHECKING_ACCOUNT',currency:'BRL',agency:'0001',number:'76543210',check_digit:'3',public_identification_value:'0001/76543210',institution:{name:'ofnubank_br_retail'}},
]
const tx=(transaction_id,extra={})=>({transaction_id,account_id:'nu',type:'OUTFLOW',category:'Transfers',description:'Pix enviado - Pessoa de Outro Banco',counterparty:{clearing_code:'077',agency:'0001',number:'12345678',check_digit:'9',document_number:ownDocument,name:null},...extra})
const signals=(rows,owners=[],owned=accounts)=>buildPanoramaTransferSignals(rows,owned,owners,hash)

test('complete different-owned-account routing establishes the holder document and identifies its other own bank',()=>{
  const ownCross=tx('cross')
  const ownOther=tx('other',{account_id:'inter',type:'INFLOW',description:'Pix recebido - Conta Própria',counterparty:{clearing_code:'542',agency:'0001',number:'88888888',check_digit:'4',document_number:ownDocument,name:null}})
  const result=signals([ownOther,ownCross])
  assert.equal(result.get('cross').sameOwner,true)
  assert.equal(result.get('cross').counterpartyAccountId,'inter')
  assert.equal(result.get('other').sameOwner,true)
  assert.equal(result.get('other').counterpartyAccountId,null)
  assert.equal(result.get('other').transferLike,true)
})
test('a matching number at a different bank, agency or check digit cannot establish document ownership',()=>{
  for(const changed of [{clearing_code:'260'},{clearing_code:'999'},{agency:'0002'},{check_digit:'8'},{check_digit:null}]) {
    const row=tx('wrong');row.counterparty={...row.counterparty,...changed}
    const value=signals([row]).get('wrong')
    assert.equal(value.sameOwner,false,JSON.stringify(changed))
    assert.equal(value.counterpartyAccountId,null)
  }
  const sameAccount=tx('self',{account_id:'inter'})
  assert.equal(signals([sameAccount]).get('self').sameOwner,false)
  const unknownSource=tx('unknown',{account_id:'not-connected'})
  assert.equal(signals([unknownSource]).get('unknown').sameOwner,false)
})
test('routing normalizes padding and explicit inline digits, without guessing whether the final number digit is duplicated',()=>{
  const owned=accounts.map(a=>a.account_id==='inter'?{...a,number:'12345678-9',public_identification_value:'0001/12345678-9'}:a)
  const row=tx('formatted');row.counterparty={...row.counterparty,clearing_code:77,agency:'1',number:'00012345678',check_digit:'9'}
  assert.equal(signals([row],[],owned).get('formatted').counterpartyAccountId,'inter')
  const mismatch=accounts.map(a=>a.account_id==='inter'?{...a,number:'12345679',public_identification_value:'0001/12345679'}:a)
  const short=tx('short');short.counterparty={...short.counterparty,number:'1234567'}
  assert.equal(signals([short],[],mismatch).get('short').counterpartyAccountId,null)
  const conflictingPublic=accounts.map(a=>a.account_id==='inter'?{...a,public_identification_value:'0001/99999999'}:a)
  assert.equal(signals([row],[],conflictingPublic).get('formatted').sameOwner,false)
})
test('unknown bank slugs, noncash accounts and ambiguous duplicated routes do not grant routing proof',()=>{
  for(const changed of [{institution:{name:'otherinterbank_br_retail'}},{category:'LOAN_ACCOUNT'},{currency:'USD'}]) {
    const owned=accounts.map(a=>a.account_id==='inter'?{...a,...changed}:a)
    assert.equal(signals([tx('no')],[],owned).get('no').sameOwner,false)
  }
  const duplicated=[...accounts,{...accounts[0],account_id:'inter-duplicate'}]
  assert.equal(signals([tx('ambiguous')],[],duplicated).get('ambiguous').counterpartyAccountId,null)
  assert.equal(signals([tx('ambiguous')],[],duplicated).get('ambiguous').sameOwner,false)
})
test('masked suffixes and invalid complete documents cannot identify a holder',()=>{
  const external=tx('outside',{counterparty:{clearing_code:'542',agency:'0001',number:'88888888',check_digit:'4',document_number:ownDocument,name:null}})
  for(const document_number of ['***.***.***-'+ownDocument.slice(-2),ownDocument.slice(-2),'11111111111',ownDocument.slice(0,10)+(Number(ownDocument[10])+1)%10]) {
    const owners=[{document_id:{document_type:'CPF',document_number}}]
    assert.equal(signals([external],owners).get('outside').sameOwner,false,document_number)
  }
  const owners=[{document_id:{document_type:'CPF',document_number:ownDocument}}]
  assert.equal(signals([external],owners).get('outside').sameOwner,true)
  const other=tx('another',{counterparty:{...external.counterparty,document_number:otherDocument}})
  assert.equal(signals([other],owners).get('another').sameOwner,false)
})
test('validated CNPJ owner documents are supported but a contradictory document type is rejected',()=>{
  const company=cnpj('283651470001')
  const row=tx('company',{counterparty:{clearing_code:'542',agency:'0001',number:'88888888',check_digit:'4',document_number:company,name:null}})
  assert.equal(signals([row],[{document_id:{document_type:'CNPJ',document_number:company}}]).get('company').sameOwner,true)
  assert.equal(signals([row],[{document_id:{document_type:'CPF',document_number:company}}]).get('company').sameOwner,false)
})
test('only a complete long owner name matches a counterparty or an anchored Pix description',()=>{
  const name='Alice Mariana de Exemplo'
  const owners=[{display_name:name,document_id:{document_type:'CPF',document_number:'***.***.***-00'}}]
  const party={clearing_code:'542',agency:'0001',number:'88888888',check_digit:'4',document_number:null,name:null}
  const variants=[
    {type:'INFLOW',description:'Pix recebido - ALICE MARIANA DE EXEMPLO'},
    {type:'OUTFLOW',description:'Transferência enviada pelo Pix|Alice Mariana de Exemplo'},
    {type:'INFLOW',description:'Pix recebido - outro',counterparty:{...party,name}},
  ]
  for(const value of variants)assert.equal(signals([tx('name',{...value,counterparty:value.counterparty || party})],owners).get('name').sameOwner,true)
  for(const description of ['Pix recebido - Alice Mariana','Pix recebido - Alice M de Exemplo','Pix recebido - Alice Mariana de Exemplo Silva','Pagamento a Alice Mariana de Exemplo','Pix recebido - Alice Mariana de Exemplo | almoço','Pix enviado - Alice Mariana de Exemplo']) {
    assert.equal(signals([tx('name',{type:'INFLOW',description,counterparty:party})],owners).get('name').sameOwner,false,description)
  }
  const contradictory=tx('different',{type:'INFLOW',description:'Pix recebido - '+name,counterparty:{...party,name:'Outra Pessoa de Exemplo'}})
  assert.equal(signals([contradictory],owners).get('different').sameOwner,false)
  const legacy=[{first_name:'Alice Mariana',last_name:'de Exemplo'}]
  assert.equal(signals([tx('legacy',{type:'INFLOW',description:'Pix recebido - '+name,counterparty:party})],legacy).get('legacy').sameOwner,true)
})
test('a name match does not teach the document of a possible homonym to unrelated transfers',()=>{
  const owners=[{display_name:'Alice Mariana de Exemplo'}]
  const named=tx('named',{type:'INFLOW',description:'Pix recebido - Alice Mariana de Exemplo',counterparty:{clearing_code:'542',agency:'0001',number:'88888888',check_digit:'4',document_number:ownDocument,name:null}})
  const unnamed=tx('unnamed',{type:'INFLOW',description:'Pix recebido - Outra pessoa',counterparty:{...named.counterparty}})
  const result=signals([named,unnamed],owners)
  assert.equal(result.get('named').sameOwner,true)
  assert.equal(result.get('unnamed').sameOwner,false)
})
test('a complete contradictory holder document takes precedence over an identical name',()=>{
  const name='Alice Mariana de Exemplo'
  const owners=[{display_name:name,document_id:{document_type:'CPF',document_number:ownDocument}}]
  const row=tx('homonym',{type:'INFLOW',description:'Pix recebido - '+name,counterparty:{clearing_code:'542',agency:'0001',number:'88888888',check_digit:'4',document_number:otherDocument,name}})
  assert.equal(signals([row],owners).get('homonym').sameOwner,false)
  assert.equal(signals([row],owners).get('homonym').ownershipConflict,true)
})
test('missing holder knowledge is not a document contradiction',()=>{
  const row=tx('unknown-holder',{counterparty:{clearing_code:'542',agency:'0001',number:'88888888',check_digit:'4',document_number:ownDocument,name:null}})
  const missing=signals([row]).get('unknown-holder')
  assert.equal(missing.sameOwner,false);assert.equal(missing.ownershipConflict,false)
  const contradictory=signals([row],[{document_id:{document_type:'CPF',document_number:otherDocument}}]).get('unknown-holder')
  assert.equal(contradictory.sameOwner,false);assert.equal(contradictory.ownershipConflict,true)
  const matching=signals([row],[{document_id:{document_type:'CPF',document_number:ownDocument}}]).get('unknown-holder')
  assert.equal(matching.sameOwner,true);assert.equal(matching.ownershipConflict,false)
})
test('only explicit end-to-end references are hashed and no raw identity is returned',()=>{
  const rawReference='test-pix-end-to-end-reference'
  const row=tx('with-ref',{end_to_end_id:rawReference})
  const result=signals([row,tx('internal-id',{internal_identification:'generic-bank-row-id'})])
  assert.equal(result.get('with-ref').transferReference,hash('reference:'+rawReference))
  assert.equal(result.get('internal-id').transferReference,null)
  const serialized=JSON.stringify([...result.values()])
  assert.equal(serialized.includes(ownDocument),false)
  assert.equal(serialized.includes(rawReference),false)
  assert.equal(serialized.includes('Pessoa de Outro Banco'),false)
  assert.deepEqual(Object.keys(result.get('with-ref')).sort(),['counterpartyAccountId','sameOwner','ownershipConflict','transferLike','transferReference'].sort())
})
test('a nontransfer loan disbursement is not made internal merely because the holder document is known',()=>{
  const row=tx('loan',{category:'Credits & Loans',description:'Crédito de empréstimo',counterparty:{document_number:ownDocument,name:null}})
  const result=signals([row],[{document_id:{document_type:'CPF',document_number:ownDocument}}]).get('loan')
  assert.equal(result.transferLike,false);assert.equal(result.sameOwner,false)
})
test('verified operation types supply transfer evidence without conflating redemptions, payments or fees',()=>{
  const owners=[{document_id:{document_type:'CPF',document_number:ownDocument}}]
  for(const operation_type of ['PIX','TED','DOC','TRANSFERENCIA_MESMA_INSTITUICAO']) {
    const value=signals([tx('operation',{operation_type,category:'Other',description:'Movimentação',counterparty:{document_number:ownDocument}})],owners).get('operation')
    assert.equal(value.transferLike,true,operation_type);assert.equal(value.sameOwner,true,operation_type)
  }
  for(const operation_type of ['RESGATE_APLIC_FINANCEIRA','PAGAMENTO','TARIFA']) {
    const value=signals([tx('operation',{operation_type,category:'Other',description:'Movimentação',counterparty:{document_number:ownDocument}})],owners).get('operation')
    assert.equal(value.transferLike,false,operation_type);assert.equal(value.sameOwner,false,operation_type)
  }
})
test('owner projection name aliases are strict fallbacks and do not override an official full name',()=>{
  const name='Alice Mariana de Exemplo'
  const row=tx('alias',{type:'INFLOW',description:'Pix recebido - '+name,counterparty:{document_number:null,name:null}})
  for(const field of ['name','full_name'])assert.equal(signals([row],[{[field]:name}]).get('alias').sameOwner,true)
  assert.equal(signals([row],[{display_name:'Outra Mariana de Exemplo',name}]).get('alias').sameOwner,false)
})
