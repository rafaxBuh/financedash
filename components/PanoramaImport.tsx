'use client'
import { useCallback,useEffect,useState } from 'react'
import { useRouter } from 'next/navigation'
import { money } from '@/lib/finance'
type Account={id:string;name:string;category:string;currency:string;balance:number|null;collectedAt:string|null;importedAt:string}
type Status={connected:boolean;accounts:Account[];lastImport:{lastImportedAt:string;sourceSyncedAt:string|null}|null}
function dateLabel(value:string) { const date=new Date(value.includes('T')?value:value.replace(' ','T')+'Z');return isNaN(date.getTime())?'Data não informada':date.toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}) }
export default function PanoramaImport({showAccounts=true}:{showAccounts?:boolean}) {
  const router=useRouter(),[status,setStatus]=useState<Status|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('')
  const [days,setDays]=useState(90),[profile,setProfile]=useState('unassigned')
  const reload=useCallback(async()=>{const response=await fetch('/api/panorama/status',{cache:'no-store'});if(!response.ok)throw Error();setStatus(await response.json())},[])
  useEffect(()=>{reload().catch(()=>{})},[reload])
  async function sync() {
    setBusy(true);setError('');setMessage('')
    try {const response=await fetch('/api/panorama/sync',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({days,profile})});const result=await response.json();if(!response.ok)throw Error(result.error);setMessage(`${result.imported} novos lançamentos importados, ${result.accounts} contas consultadas e ${result.skipped} registros fora do fluxo de caixa ignorados.`);await reload();router.refresh()}
    catch(error){setError(error instanceof Error?error.message:'Não foi possível importar os dados.')}
    finally{setBusy(false)}
  }
  if(!status?.connected)return null
  return <section className="glass-panel rounded-2xl p-5 space-y-5"><div><h2 className="text-lg font-semibold">Importar dados da Belvo</h2><p className="text-sm text-text-secondary mt-2">Copie as movimentações já disponíveis na sua conexão para o Finance Dash. Repetir a importação preserva seus lançamentos e classificações.</p></div><div className="flex flex-wrap gap-3 items-end"><label className="text-sm">Período<select value={days} onChange={event=>setDays(Number(event.target.value))} disabled={busy} className="block bg-[#161616] border border-white/15 rounded-lg p-2.5 mt-2">{[30,60,90].map(days=><option key={days} value={days}>{days} dias</option>)}</select></label><label className="text-sm">Perfil dos novos registros<select value={profile} onChange={event=>setProfile(event.target.value)} disabled={busy} className="block bg-[#161616] border border-white/15 rounded-lg p-2.5 mt-2"><option value="unassigned">Classificar depois</option><option value="PF">Pessoa física</option><option value="PJ">Pessoa jurídica</option></select></label><button onClick={sync} disabled={busy} className="bg-accent hover:bg-accent-hover rounded-xl px-5 py-3 font-semibold disabled:opacity-50">{busy?'Importando…':'Sincronizar dados'}</button></div>
  {message&&<p role="status" className="text-emerald-300 text-sm">{message}</p>}{error&&<p role="alert" className="text-red-300 text-sm">{error}</p>}
  {status.lastImport&&<p className="text-sm text-text-muted">Última importação: {dateLabel(status.lastImport.lastImportedAt)}{status.lastImport.sourceSyncedAt?` · Dados da Belvo coletados em ${dateLabel(status.lastImport.sourceSyncedAt)}`:''}</p>}
  <p className="text-sm text-text-muted">O fluxo de caixa usa contas correntes e poupanças em BRL. Compras de cartão são excluídas desse extrato para não somar a compra e o pagamento da fatura. A importação lê dados armazenados na Belvo; não solicita nova coleta ao banco.</p>
  {showAccounts&&status.accounts.length>0&&<div className="grid sm:grid-cols-2 gap-3">{status.accounts.map(account=><div key={account.id} className="border border-white/10 rounded-xl p-4"><h3 className="font-semibold">{account.name}</h3><p className="text-sm text-text-secondary mt-1">{account.category==='CHECKING_ACCOUNT'?'Conta corrente':account.category==='SAVINGS_ACCOUNT'?'Poupança':account.category==='CREDIT_CARD'?'Cartão de crédito':'Conta bancária'} · {account.currency}</p><p className="mt-3 font-semibold">{account.balance===null?'Saldo não disponibilizado':account.currency==='BRL'?money(account.balance):`${account.currency} ${account.balance}`}</p><p className="text-sm text-text-muted mt-2">Coleta: {dateLabel(account.collectedAt || account.importedAt)}</p></div>)}</div>}
  </section>
}
