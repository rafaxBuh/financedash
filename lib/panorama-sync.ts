import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import { addDays, parseISO } from 'date-fns'
import { getDB } from './db'
import { initFinanceDB } from './finance-db'
import { withPanoramaReader, type PanoramaResource } from './panorama'
import { parsePanoramaPage, normalizePanoramaTransaction, normalizePanoramaAccount, isCashAccount } from './panorama-data'
import { dateKey, todayKey, type Profile, type Position } from './finance'

let initialization: Promise<void> | undefined
export function initPanoramaImport() {
  if (!initialization) initialization = (async()=>{
    await initFinanceDB()
    const sql=getDB()
    await sql`CREATE TABLE IF NOT EXISTS panorama_accounts (
      user_id VARCHAR(191) NOT NULL, account_id VARCHAR(191) NOT NULL, snapshot_id CHAR(36) NOT NULL, name VARCHAR(200) NOT NULL,
      category VARCHAR(100) NOT NULL, currency CHAR(3) NOT NULL, balance DECIMAL(14,2),
      profile ENUM('PF','PJ','unassigned') NOT NULL DEFAULT 'unassigned', collected_at VARCHAR(40),
      imported_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(user_id,account_id,snapshot_id), FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    await sql`CREATE TABLE IF NOT EXISTS panorama_imports (
      user_id VARCHAR(191) PRIMARY KEY, snapshot_id CHAR(36) NOT NULL, last_imported_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      source_synced_at VARCHAR(40), imported_count INTEGER NOT NULL, skipped_count INTEGER NOT NULL,
      date_from DATE NOT NULL, date_to DATE NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  })().catch(error=>{initialization=undefined;throw error})
  return initialization
}
type Reader=(resource:PanoramaResource,args?:Record<string,unknown>)=>Promise<unknown>
async function allPages(read:Reader,resource:'accounts'|'transactions',args:Record<string,unknown>) {
  const records:Record<string,unknown>[]=[]
  let cursor:string|null=null,lastSyncedAt:string|null=null
  const seen=new Set<string>()
  for(let page=0;page<50;page++) {
    const payload=await read(resource,{...args,page_size:20,...(cursor?{cursor}:{})})
    const parsed=parsePanoramaPage(payload,resource)
    records.push(...parsed.records)
    if(parsed.lastSyncedAt)lastSyncedAt=parsed.lastSyncedAt
    if(!parsed.nextCursor)return {records,lastSyncedAt}
    if(seen.has(parsed.nextCursor))throw Error('Paginação repetida na Belvo')
    seen.add(parsed.nextCursor);cursor=parsed.nextCursor
  }
  throw Error('Janela muito extensa para esta importação. Selecione um período menor.')
}
export class PanoramaSyncFailure extends Error {
  constructor(readonly stage:string,readonly code:string) {super('A importação não foi concluída.');this.name='PanoramaSyncFailure'}
}
export async function syncPanorama(userId:string,profile:Profile,days:30|60|90) {
  let stage='initialize'
  try {
  await initPanoramaImport()
  const today=todayKey(),from=dateKey(addDays(parseISO(today),1-days))
  // Read stored data only. No refresh_connection calls or consumption of bank retrieval quotas.
  const {accountData,transactionData}=await withPanoramaReader(userId,async read=>{
    stage='read_accounts'
    const accountData=await allPages(read,'accounts',{currency:'BRL'})
    stage='read_transactions'
    const transactionData=await allPages(read,'transactions',{start_date:from,end_date:today})
    return {accountData,transactionData}
  })
  stage='map_records'
  const accounts=accountData.records.map(normalizePanoramaAccount).filter((row):row is NonNullable<typeof row>=>row!==null)
  if(accountData.records.length && !accounts.length)throw Error('O formato das contas precisa ser verificado antes da importação.')
  const currencies=Object.fromEntries(accounts.map(a=>[a.id,a.currency]))
  const transactions=transactionData.records.map(row=>normalizePanoramaTransaction(row,currencies)).filter((row):row is NonNullable<typeof row>=>row!==null)
  if(transactionData.records.length && !transactions.length) throw Error('O formato das movimentações precisa ser verificado antes da importação.')
  const sql=getDB()
  const snapshotId=randomUUID()
  const cashIds=new Set(accounts.filter(account=>account.currency==='BRL' && ['CHECKING_ACCOUNT','SAVINGS_ACCOUNT'].includes(account.category)).map(account=>account.id))
  let imported=0,skipped=transactionData.records.length-transactions.length
  stage='save_transactions'
  for(const tx of transactions) {
    // Card purchases and their checking-account bill payment must not both enter the cash ledger.
    if(!tx.accountId || !cashIds.has(tx.accountId) || tx.date>today || tx.date<from || tx.amount>999999999.99){skipped++;continue}
    const stable=tx.id.length<=100?tx.id:createHash('sha256').update(tx.id).digest('hex')
    const id=`belvo_${userId}_${stable}`
    const result=await sql`INSERT INTO transactions(id,user_id,description,amount,type,category,date)
      VALUES(${id},${userId},${tx.description.slice(0,200)},${tx.amount},${tx.type},${tx.category.slice(0,100)},${tx.date})
      ON DUPLICATE KEY UPDATE id=id`
    if(result.affectedRows===1)imported++
    await sql`INSERT INTO finance_profiles(user_id,record_id,profile) VALUES(${userId},${id},${profile})
      ON DUPLICATE KEY UPDATE profile=profile`
  }
  stage='save_accounts'
  for(const account of accounts) {
    if(account.id.length>191 || (account.balance!==null && Math.abs(account.balance)>999999999999.99))continue
    await sql`INSERT INTO panorama_accounts(user_id,account_id,snapshot_id,name,category,currency,balance,profile,collected_at)
      VALUES(${userId},${account.id},${snapshotId},${account.name.slice(0,200)},${account.category.slice(0,100)},${account.currency},${account.balance},${profile},${account.updatedAt})
      ON DUPLICATE KEY UPDATE name=VALUES(name),category=VALUES(category),currency=VALUES(currency),balance=VALUES(balance),collected_at=VALUES(collected_at),imported_at=CURRENT_TIMESTAMP`
  }
  stage='save_import'
  const source=transactionData.lastSyncedAt || accountData.lastSyncedAt
  await sql`INSERT INTO panorama_imports(user_id,snapshot_id,source_synced_at,imported_count,skipped_count,date_from,date_to)
    VALUES(${userId},${snapshotId},${source},${imported},${skipped},${from},${today})
    ON DUPLICATE KEY UPDATE snapshot_id=VALUES(snapshot_id),source_synced_at=VALUES(source_synced_at),imported_count=VALUES(imported_count),skipped_count=VALUES(skipped_count),date_from=VALUES(date_from),date_to=VALUES(date_to),last_imported_at=CURRENT_TIMESTAMP`
  return {imported,skipped,accounts:accounts.length,from,to:today,sourceSyncedAt:source}
  } catch(error) {
    const value=error as {code?:unknown;name?:unknown}
    const code=typeof value?.code==='string' && /^[a-zA-Z0-9_]+$/.test(value.code)?value.code:'unknown'
    throw new PanoramaSyncFailure(stage,code)
  }
}
export async function panoramaImportStatus(userId:string) {
  await initPanoramaImport()
  const sql=getDB()
  const [imports,accounts]=await Promise.all([
    sql`SELECT last_imported_at AS lastImportedAt,source_synced_at AS sourceSyncedAt,imported_count AS importedCount,skipped_count AS skippedCount FROM panorama_imports WHERE user_id=${userId}`,
    sql`SELECT a.account_id AS id,a.name,a.category,a.currency,a.balance,a.profile,a.collected_at AS collectedAt,a.imported_at AS importedAt FROM panorama_accounts a JOIN panorama_imports i ON i.user_id=a.user_id AND i.snapshot_id=a.snapshot_id WHERE a.user_id=${userId}`,
  ])
  return {lastImport:imports[0] || null,accounts:accounts.map(row=>({id:String(row.id),name:String(row.name),category:String(row.category),currency:String(row.currency),profile:String(row.profile),collectedAt:row.collectedAt as string|null,importedAt:String(row.importedAt),balance:row.balance===null?null:Number(row.balance)}))}
}
export async function panoramaPositions(userId:string):Promise<Position[]> {
  const {accounts}=await panoramaImportStatus(userId)
  return accounts.filter(account=>isCashAccount(account)).map(account=>({
    id:`bank:${account.id}`,name:account.name,kind:'account',profile:account.profile as Profile,amount:Number(account.balance),
    limit:0,payment:0,dueDate:null,remaining:0,payoff:null,updatedAt:account.collectedAt || account.importedAt,source:'belvo',
  }))
}
