import 'server-only'
import { createHash, createHmac, randomUUID } from 'node:crypto'
import { addDays, parseISO } from 'date-fns'
import { getDB } from './db'
import { initFinanceDB } from './finance-db'
import { withPanoramaReader, type PanoramaResource } from './panorama'
import { parsePanoramaPage, normalizePanoramaTransaction, normalizePanoramaAccount, isCashAccount } from './panorama-data'
import { dateKey, todayKey, type Position } from './finance'
import { categorizeStatement, statementCategoryOptions } from './statement-categories'
import { buildPanoramaTransferSignals } from './transfer-signals'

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
    await sql`CREATE TABLE IF NOT EXISTS panorama_transaction_details (
      user_id VARCHAR(191) NOT NULL, transaction_id VARCHAR(191) NOT NULL,
      account_id VARCHAR(191) NOT NULL, account_name VARCHAR(200) NOT NULL,
      source_category VARCHAR(200), automatic_category VARCHAR(100) NOT NULL,
      category_override VARCHAR(100), PRIMARY KEY(user_id,transaction_id),
      INDEX panorama_transaction_account(user_id,account_id),
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    await sql`CREATE TABLE IF NOT EXISTS panorama_account_settings (
      user_id VARCHAR(191) NOT NULL, account_id VARCHAR(191) NOT NULL,
      profile ENUM('PF','PJ','unassigned') NOT NULL DEFAULT 'unassigned',
      PRIMARY KEY(user_id,account_id), FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    await sql`CREATE TABLE IF NOT EXISTS finance_transfer_signals (
      user_id VARCHAR(191) NOT NULL,record_id VARCHAR(191) NOT NULL,
      same_owner BOOLEAN NOT NULL DEFAULT FALSE,transfer_like BOOLEAN NOT NULL DEFAULT FALSE,
      counterparty_account_id VARCHAR(191),transfer_reference CHAR(64),
      PRIMARY KEY(user_id,record_id),FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    await sql`CREATE TABLE IF NOT EXISTS finance_transfer_overrides (
      user_id VARCHAR(191) NOT NULL,record_id VARCHAR(191) NOT NULL,
      mode ENUM('auto','internal','external') NOT NULL DEFAULT 'auto',
      PRIMARY KEY(user_id,record_id),FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    for(const type of ['income','expense'] as const)for(const name of statementCategoryOptions(type)) {
      const id=`statement-${type}-${createHash('sha256').update(name).digest('hex').slice(0,24)}`
      await sql`INSERT INTO categories(id,name,type) VALUES(${id},${name},${type}) ON DUPLICATE KEY UPDATE id=id`
    }
  })().catch(error=>{initialization=undefined;throw error})
  return initialization
}
type Reader=(resource:PanoramaResource,args?:Record<string,unknown>)=>Promise<unknown>
async function allPages(read:Reader,resource:'accounts'|'owners'|'transactions',args:Record<string,unknown>) {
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
export async function syncPanorama(userId:string,days:30|60|90) {
  let stage='initialize'
  try {
  await initPanoramaImport()
  const today=todayKey(),from=dateKey(addDays(parseISO(today),1-days))
  // Read stored data only. No refresh_connection calls or consumption of bank retrieval quotas.
  const {accountData,ownerData,transactionData}=await withPanoramaReader(userId,async read=>{
    stage='read_accounts'
    const accountData=await allPages(read,'accounts',{currency:'BRL'})
    stage='read_owners'
    const ownerData=await allPages(read,'owners',{})
    stage='read_transactions'
    const transactionData=await allPages(read,'transactions',{start_date:from,end_date:today})
    return {accountData,ownerData,transactionData}
  })
  stage='map_records'
  const accounts=accountData.records.map(normalizePanoramaAccount).filter((row):row is NonNullable<typeof row>=>row!==null)
  if(accountData.records.length && !accounts.length)throw Error('O formato das contas precisa ser verificado antes da importação.')
  const currencies=Object.fromEntries(accounts.map(a=>[a.id,a.currency]))
  const transactions=transactionData.records.map(row=>{
    const tx=normalizePanoramaTransaction(row,currencies)
    return tx?{...tx,sourceCategory:[row.category,row.subcategory].filter(v=>typeof v==='string').join(' > ').slice(0,200),category:categorizeStatement([row.category,row.subcategory],tx.description,tx.type)}:null
  }).filter((row):row is NonNullable<typeof row>=>row!==null)
  if(transactionData.records.length && !transactions.length) throw Error('O formato das movimentações precisa ser verificado antes da importação.')
  const sql=getDB()
  if(!process.env.NEXTAUTH_SECRET)throw Error('Segredo da aplicação não configurado.')
  const signals=buildPanoramaTransferSignals(transactionData.records,accountData.records,ownerData.records,
    value=>createHmac('sha256',process.env.NEXTAUTH_SECRET!).update(userId).update('\0').update(value).digest('hex'))
  const snapshotId=randomUUID()
  const cashIds=new Set(accounts.filter(account=>account.currency==='BRL' && ['CHECKING_ACCOUNT','SAVINGS_ACCOUNT'].includes(account.category)).map(account=>account.id))
  const accountNames=new Map(accounts.map(account=>[account.id,account.name]))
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
    await sql`INSERT INTO panorama_transaction_details(user_id,transaction_id,account_id,account_name,source_category,automatic_category)
      VALUES(${userId},${id},${tx.accountId},${accountNames.get(tx.accountId) || 'Conta bancária'},${tx.sourceCategory},${tx.category})
      ON DUPLICATE KEY UPDATE account_id=VALUES(account_id),account_name=VALUES(account_name),source_category=VALUES(source_category),automatic_category=VALUES(automatic_category)`
    const signal=signals.get(tx.id)
    if(signal)await sql`INSERT INTO finance_transfer_signals(user_id,record_id,same_owner,transfer_like,counterparty_account_id,transfer_reference)
      VALUES(${userId},${id},${signal.sameOwner},${signal.transferLike},${signal.counterpartyAccountId},${signal.transferReference})
      ON DUPLICATE KEY UPDATE
        same_owner=CASE WHEN ${signal.ownershipConflict} THEN VALUES(same_owner) ELSE GREATEST(same_owner,VALUES(same_owner)) END,
        transfer_like=VALUES(transfer_like),
        counterparty_account_id=CASE WHEN ${signal.ownershipConflict} THEN VALUES(counterparty_account_id) ELSE COALESCE(VALUES(counterparty_account_id),counterparty_account_id) END,
        transfer_reference=CASE WHEN ${signal.ownershipConflict} THEN VALUES(transfer_reference) ELSE COALESCE(VALUES(transfer_reference),transfer_reference) END`
  }
  await sql`UPDATE transactions t JOIN panorama_transaction_details d ON d.transaction_id=t.id AND d.user_id=t.user_id
    SET t.category=COALESCE(d.category_override,d.automatic_category) WHERE t.user_id=${userId}`
  stage='save_accounts'
  for(const account of accounts) {
    if(account.id.length>191 || (account.balance!==null && Math.abs(account.balance)>999999999999.99))continue
    await sql`INSERT INTO panorama_accounts(user_id,account_id,snapshot_id,name,category,currency,balance,collected_at)
      VALUES(${userId},${account.id},${snapshotId},${account.name.slice(0,200)},${account.category.slice(0,100)},${account.currency},${account.balance},${account.updatedAt})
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
    sql`SELECT a.account_id AS id,a.name,a.category,a.currency,a.balance,a.collected_at AS collectedAt,a.imported_at AS importedAt
      FROM panorama_accounts a JOIN panorama_imports i ON i.user_id=a.user_id AND i.snapshot_id=a.snapshot_id
      WHERE a.user_id=${userId}`,
  ])
  return {lastImport:imports[0] || null,accounts:accounts.map(row=>({id:String(row.id),name:String(row.name),category:String(row.category),currency:String(row.currency),collectedAt:row.collectedAt as string|null,importedAt:String(row.importedAt),balance:row.balance===null?null:Number(row.balance)}))}
}
export async function panoramaPositions(userId:string):Promise<Position[]> {
  const {accounts}=await panoramaImportStatus(userId)
  return accounts.filter(account=>isCashAccount(account)).map(account=>({
    id:`bank:${account.id}`,name:account.name,kind:'account',amount:Number(account.balance),
    limit:0,payment:0,dueDate:null,remaining:0,payoff:null,updatedAt:account.collectedAt || account.importedAt,source:'belvo',
  }))
}
