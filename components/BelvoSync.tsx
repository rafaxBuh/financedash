'use client'
import Link from 'next/link'
import PanoramaImport from './PanoramaImport'
export default function BelvoSync() {
  return <div className="space-y-2"><PanoramaImport showAccounts={false}/><div className="text-right"><Link href="/contas" className="text-accent text-sm">Gerenciar bancos</Link></div></div>
}
