'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
export default function BelvoSync() {
  const router = useRouter()
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('')
  async function sync() {
    setBusy(true); setMessage('')
    try { const response = await fetch('/api/belvo/sync', { method: 'POST' }); const result = await response.json(); if (!response.ok) throw new Error(result.error); setMessage(`${result.imported} movimentações importadas; ${result.skipped} pendentes, sem direção ou fora de BRL ignoradas.`); router.refresh() }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Falha de conexão.') } finally { setBusy(false) }
  }
  return <div className="glass-panel rounded-2xl p-5 space-y-3"><div className="flex flex-wrap justify-between items-center gap-4"><div><h2 className="font-semibold">Importar da Belvo</h2><p className="text-sm text-text-secondary mt-1">Importe as movimentações já disponíveis de uma conexão autorizada na Belvo.</p></div><button disabled={busy} onClick={sync} className="border border-accent/40 text-accent px-4 py-2 rounded-xl text-sm disabled:opacity-50">{busy ? 'Importando…' : 'Sincronizar Belvo'}</button></div><p className="text-sm text-text-muted">A ativação requer credenciais de API e vínculo autorizado no servidor. A conexão MCP usada no vídeo não é transferida automaticamente para este aplicativo.</p>{message && <p role="status" className="text-sm text-orange-300">{message}</p>}</div>
}
