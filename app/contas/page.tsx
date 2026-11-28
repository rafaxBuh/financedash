'use client'
import { useEffect, useState } from 'react'
import { Building2, CheckCircle2, ExternalLink } from 'lucide-react'
import PanoramaImport from '@/components/PanoramaImport'
const messages:Record<string,string>={connected:'Banco conectado.',cancelled:'Autorização cancelada.',failed:'Não foi possível conectar. Tente novamente.',expired:'Autorização expirada. Conecte novamente.',unavailable:'Belvo indisponível. Tente novamente.',rate:'Aguarde alguns minutos e tente novamente.'}
export default function ContasPage() {
  const [connected,setConnected]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState('')
  useEffect(()=>{
    setNotice(messages[new URLSearchParams(window.location.search).get('belvo') || ''] || '')
    fetch('/api/panorama/status',{cache:'no-store'}).then(async response=>{
      const data=await response.json();if(!response.ok)throw Error();setConnected(data.connected)
    }).catch(()=>setError('Não foi possível consultar a conexão.')).finally(()=>setLoading(false))
  },[])
  async function disconnect() {
    if(!window.confirm('Desconectar a Belvo? O extrato salvo será mantido.'))return
    setError('');setLoading(true)
    try{const response=await fetch('/api/panorama/status',{method:'DELETE'});if(!response.ok)throw Error();setConnected(false);setNotice('Aplicativo desconectado.');window.location.reload()}
    catch{setError('Não foi possível desconectar.')}finally{setLoading(false)}
  }
  return <div className="p-4 sm:p-6 lg:p-10 space-y-6 max-w-5xl mx-auto">
    <h1 className="text-3xl font-bold">Contas bancárias</h1>
    {notice&&<p role="status" className="text-emerald-300 text-sm">{notice}</p>}{error&&<p role="alert" className="text-red-300 text-sm">{error}</p>}
    <section className="glass-panel rounded-2xl p-5 flex flex-wrap justify-between items-center gap-4">
      <div className="flex items-center gap-3"><Building2 className="text-accent"/><div><h2 className="font-semibold">Belvo</h2><p className="text-sm text-text-secondary flex items-center gap-1.5">{connected&&<CheckCircle2 size={15} className="text-emerald-400"/>}{loading?'Verificando…':connected?'Conectada':'Conecte seu banco para importar o extrato.'}</p></div></div>
      <div className="flex flex-wrap gap-3 items-center"><form method="post" action="/api/panorama/connect"><button disabled={loading} className="rounded-xl bg-accent hover:bg-accent-hover px-4 py-2.5 text-sm font-semibold disabled:opacity-50">{connected?'Renovar conexão':'Conectar banco'}</button></form><a href="https://panorama.belvo.com/dashboard/" target="_blank" rel="noopener noreferrer" className="inline-flex gap-1.5 items-center text-sm text-text-secondary">Gerenciar bancos<ExternalLink size={14}/></a>{connected&&<button disabled={loading} onClick={disconnect} className="text-sm text-text-muted">Desconectar</button>}</div>
    </section>
    <PanoramaImport/>
  </div>
}
