'use client'
import { useEffect, useState } from 'react'
import { Building2, ShieldCheck, CheckCircle2, ExternalLink, AlertCircle } from 'lucide-react'
import PanoramaImport from '@/components/PanoramaImport'
const messages: Record<string,string> = {
  connected: 'Autorização da Belvo concluída. O Finance Dash pode consultar os recursos que você autorizou.',
  cancelled: 'A autorização foi cancelada. Nenhuma conexão nova foi ativada.',
  failed: 'Não foi possível concluir a autorização. Tente conectar novamente.',
  expired: 'O pedido de autorização expirou. Clique em Conectar com a Belvo para iniciar um novo pedido.',
  unavailable: 'Não foi possível iniciar a autorização na Belvo. Tente novamente em alguns instantes.',
  rate: 'Aguarde alguns minutos antes de tentar novamente.',
}
export default function ContasPage() {
  const [connected,setConnected] = useState(false), [loading,setLoading] = useState(true), [error,setError] = useState(''), [notice,setNotice] = useState('')
  useEffect(()=>{
    setNotice(messages[new URLSearchParams(window.location.search).get('belvo') || ''] || '')
    fetch('/api/panorama/status',{cache:'no-store'}).then(async response=>{
      const data=await response.json();if(!response.ok)throw Error(data.error);setConnected(data.connected)
    }).catch(()=>setError('Não foi possível consultar a conexão. Atualize a página para tentar novamente.')).finally(()=>setLoading(false))
  },[])
  async function disconnect() {
    if (!window.confirm('Desconectar o Finance Dash da Belvo? Seus lançamentos já salvos serão mantidos.')) return
    setError('');setLoading(true)
    try { const response=await fetch('/api/panorama/status',{method:'DELETE'});if(!response.ok)throw Error();setConnected(false);setNotice('Conexão removida deste aplicativo. Você também pode revisar os consentimentos no Panorama da Belvo.') }
    catch {setError('Não foi possível desconectar. Tente novamente.')}finally{setLoading(false)}
  }
  return <div className="p-6 lg:p-10 space-y-6 max-w-5xl mx-auto"><header><p className="text-accent text-sm font-semibold uppercase tracking-widest mb-2">Open Finance</p><h1 className="text-3xl font-bold">Contas bancárias</h1><p className="text-text-secondary mt-2">Conecte o Finance Dash ao Panorama da Belvo.</p></header>
    {notice && <p role="status" className="rounded-xl border border-orange-400/30 bg-orange-400/5 p-4 text-sm">{notice}</p>}
    {error && <p role="alert" className="rounded-xl border border-red-400/30 p-4 text-red-300 flex gap-2"><AlertCircle size={20}/>{error}</p>}
    <section className="glass-panel rounded-2xl p-6 sm:p-8 space-y-6"><div className="flex items-start gap-4"><div className="rounded-2xl bg-accent/10 text-accent p-4"><Building2 size={30}/></div><div><h2 className="text-2xl font-semibold">Belvo Panorama</h2><p className="text-text-secondary mt-2">Use a mesma conta Belvo em que você já conectou seu banco. Você será direcionado à Belvo para revisar e autorizar o acesso do Finance Dash.</p></div></div>
    <div className="border-t border-white/10 pt-5"><p className="flex items-center gap-2 font-semibold">{connected && <CheckCircle2 className="text-emerald-400" size={20}/>} {loading ? 'Verificando conexão…' : connected ? 'Finance Dash autorizado na Belvo' : 'Finance Dash ainda não autorizado'}</p><p className="text-sm text-text-secondary mt-2">{connected ? 'A autorização está salva. Use Sincronizar dados abaixo para copiar as movimentações disponíveis para o painel.' : 'Ter um banco conectado no Panorama é o primeiro passo. A autorização abaixo permite que este aplicativo use essa conexão.'}</p></div>
    <div className="flex flex-wrap gap-3 items-center"><form method="post" action="/api/panorama/connect"><button disabled={loading} className="rounded-xl bg-accent hover:bg-accent-hover px-5 py-3 font-semibold disabled:opacity-50">{connected ? 'Reautorizar Belvo' : 'Conectar com a Belvo'}</button></form><a href="https://panorama.belvo.com/dashboard/" target="_blank" rel="noopener noreferrer" className="rounded-xl border border-white/15 px-4 py-3 inline-flex gap-2 items-center text-sm">Gerenciar bancos na Belvo <ExternalLink size={16}/></a>{connected && <button disabled={loading} onClick={disconnect} className="text-sm text-text-secondary px-3 py-2">Desconectar aplicativo</button>}</div></section>
    <PanoramaImport />
    <section className="glass-panel rounded-2xl p-5 flex gap-3"><ShieldCheck className="text-accent shrink-0"/><p className="text-sm text-text-secondary leading-relaxed">Sua senha bancária é informada somente no fluxo oficial do banco. Os tokens da autorização ficam criptografados no servidor e vinculados ao seu usuário. A conexão não permite movimentar dinheiro.</p></section>
  </div>
}
