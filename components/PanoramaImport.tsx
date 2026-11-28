'use client'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { money } from '@/lib/finance'
import { bankAccountLabel } from '@/lib/statement-categories'
import { classifyBankAccount } from '@/app/finance-actions'

type Account={id:string;name:string;category:string;currency:string;profile:string;balance:number|null;collectedAt:string|null;importedAt:string}
type Status={connected:boolean;accounts:Account[];lastImport:{lastImportedAt:string;sourceSyncedAt:string|null}|null}
function dateLabel(value:string) {
  const date=new Date(value.includes('T')?value:value.replace(' ','T')+'Z')
  return isNaN(date.getTime())?'Data indisponível':date.toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'})
}
const selectClass='bg-[#161616] border border-white/15 rounded-lg p-2.5 text-sm max-w-full'
export default function PanoramaImport({showAccounts=true}:{showAccounts?:boolean}) {
  const router=useRouter()
  const [status,setStatus]=useState<Status|null>(null),[busy,setBusy]=useState(false),[saving,setSaving]=useState('')
  const [message,setMessage]=useState(''),[error,setError]=useState(''),[days,setDays]=useState(90)
  const reload=useCallback(async()=>{
    const response=await fetch('/api/panorama/status',{cache:'no-store'})
    if(!response.ok)throw Error('Não foi possível carregar as contas.')
    setStatus(await response.json())
  },[])
  useEffect(()=>{reload().catch(()=>{})},[reload])
  async function sync() {
    setBusy(true);setError('');setMessage('')
    try {
      const response=await fetch('/api/panorama/sync',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({days,profile:'unassigned'})})
      const result=await response.json()
      if(!response.ok)throw Error(result.error)
      setMessage(result.imported?`${result.imported} novos lançamentos categorizados.`:'Extrato atualizado.')
      await reload();router.refresh()
    } catch(error){setError(error instanceof Error?error.message:'Não foi possível atualizar o extrato.')}
    finally{setBusy(false)}
  }
  async function classify(id:string,profile:string) {
    setSaving(id);setError('')
    try{await classifyBankAccount(id,profile);await reload();router.refresh()}
    catch(error){setError(error instanceof Error?error.message:'Não foi possível classificar a conta.')}
    finally{setSaving('')}
  }
  if(!status?.connected)return showAccounts?null:<Link href="/contas" className="inline-block text-accent text-sm">Conectar banco</Link>
  const cashTypes=['CHECKING_ACCOUNT','SAVINGS_ACCOUNT']
  const groups=[
    {label:'Cartões de crédito',accounts:status.accounts.filter(a=>a.category==='CREDIT_CARD')},
    {label:'Empréstimos',accounts:status.accounts.filter(a=>a.category==='LOAN_ACCOUNT')},
    {label:'Outras contas',accounts:status.accounts.filter(a=>![...cashTypes,'CREDIT_CARD','LOAN_ACCOUNT'].includes(a.category))},
  ]
  const accountCard=(account:Account)=><article key={account.id} className="border border-white/10 rounded-xl p-4 space-y-3">
    <div><p className="text-xs text-text-muted">{bankAccountLabel(account.category)}</p><h3 className="font-semibold mt-1">{account.name}</h3></div>
    <p className="font-semibold">{account.balance===null?'Saldo indisponível':account.currency==='BRL'?money(account.balance):new Intl.NumberFormat('pt-BR',{style:'currency',currency:account.currency}).format(account.balance)}</p>
    <div className="flex flex-wrap items-center justify-between gap-2"><select aria-label={`Perfil de ${account.name}`} value={account.profile} disabled={busy || !!saving} onChange={event=>classify(account.id,event.target.value)} className={selectClass}><option value="unassigned">A classificar</option><option value="PF">Pessoa física</option><option value="PJ">Pessoa jurídica</option></select>{cashTypes.includes(account.category)&&<Link className="text-accent text-sm" href={`/transacoes?conta=${encodeURIComponent(account.id)}`}>Ver extrato</Link>}</div>
  </article>
  return <section className="glass-panel rounded-2xl p-4 sm:p-5 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div><h2 className="font-semibold">{showAccounts?'Minhas contas':'Extrato bancário'}</h2>{status.lastImport&&<p className="text-xs text-text-muted mt-1">Atualizado em {dateLabel(status.lastImport.sourceSyncedAt || status.lastImport.lastImportedAt)}</p>}</div>
      <div className="flex flex-wrap gap-2 items-center"><select aria-label="Período de importação" value={days} onChange={event=>setDays(Number(event.target.value))} disabled={busy} className={selectClass}>{[30,60,90].map(value=><option key={value} value={value}>{value} dias</option>)}</select><button onClick={sync} disabled={busy || !!saving} className="bg-accent hover:bg-accent-hover rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-50">{busy?'Atualizando…':'Atualizar extrato'}</button></div>
    </div>
    {message&&<p role="status" className="text-emerald-300 text-sm">{message}</p>}{error&&<p role="alert" className="text-red-300 text-sm">{error}</p>}
    {showAccounts&&<>
      <div className="grid sm:grid-cols-2 gap-3">{status.accounts.filter(a=>cashTypes.includes(a.category)).map(accountCard)}</div>
      {groups.filter(group=>group.accounts.length>0).map(group=><details key={group.label} className="border-t border-white/10 pt-4"><summary className="cursor-pointer font-medium text-sm">{group.label} ({group.accounts.length})</summary><div className="grid sm:grid-cols-2 gap-3 mt-4">{group.accounts.map(accountCard)}</div></details>)}
      {!status.accounts.length&&<p className="text-sm text-text-muted">Atualize o extrato para carregar suas contas.</p>}
      <p className="text-xs text-text-muted">O perfil da conta vale para movimentações sem perfil próprio. O fluxo de caixa usa contas correntes e poupanças.</p>
    </>}
  </section>
}
