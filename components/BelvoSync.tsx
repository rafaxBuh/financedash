'use client'
import Link from 'next/link'
import PanoramaImport from './PanoramaImport'
export default function BelvoSync() {
  return <div className="space-y-4"><section className="glass-panel rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4"><div><h2 className="font-semibold">Conexão bancária com a Belvo</h2><p className="text-sm text-text-secondary mt-1">Autorize o Finance Dash a acessar os bancos que você conectou no Panorama.</p></div><Link href="/contas" className="text-accent border border-accent/30 px-4 py-2 rounded-xl text-sm">Gerenciar conexão Belvo</Link></section><PanoramaImport showAccounts={false}/></div>
}
