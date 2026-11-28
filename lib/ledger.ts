import 'server-only'
import { getDB } from './db'
import { initPanoramaImport } from './panorama-sync'
import { classifyTransfers, type ClassifiedTransaction } from './transfers'
import type { Transaction } from './types'

/** Load and reconcile the complete tenant ledger before any date/account filter. */
export async function loadLedger(userId:string):Promise<ClassifiedTransaction[]> {
  await initPanoramaImport()
  const rows=await getDB()`SELECT t.id,t.description,t.amount,t.type,t.category,
    DATE_FORMAT(t.date,'%Y-%m-%d') AS date,t.created_at AS createdAt,
    d.account_id AS accountId,d.account_name AS accountName,d.automatic_category AS automaticCategory,
    d.category_override IS NOT NULL AS categoryEdited,
    s.same_owner AS sameOwner,s.transfer_like AS transferLike,
    s.counterparty_account_id AS counterpartyAccountId,s.transfer_reference AS transferReference,
    NULLIF(o.mode,'auto') AS transferOverride
    FROM transactions t
    LEFT JOIN panorama_transaction_details d ON d.user_id=t.user_id AND d.transaction_id=t.id
    LEFT JOIN finance_transfer_signals s ON s.user_id=t.user_id AND s.record_id=t.id
    LEFT JOIN finance_transfer_overrides o ON o.user_id=t.user_id AND o.record_id=t.id
    WHERE t.user_id=${userId} AND t.deleted=FALSE ORDER BY t.date DESC,t.created_at DESC,t.id`
  return classifyTransfers(rows.map(row=>({...row,
    category:row.category==='Freelance'?'Trabalho autônomo':String(row.category),amount:Number(row.amount),
    categoryEdited:Boolean(row.categoryEdited),sameOwner:Boolean(row.sameOwner),
    transferLike:row.transferLike===null?undefined:Boolean(row.transferLike),
  })) as Transaction[])
}
