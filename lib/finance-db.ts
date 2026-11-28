import { getDB, initDB } from './db'
let initialization: Promise<void> | undefined
export function initFinanceDB() {
  if (!initialization) initialization = initialize().catch(error => { initialization = undefined; throw error })
  return initialization
}
async function initialize() {
  await initDB()
  const sql = getDB()
  await sql`CREATE TABLE IF NOT EXISTS finance_profiles (
    user_id VARCHAR(191) NOT NULL, record_id VARCHAR(191) NOT NULL, profile ENUM('PF','PJ','unassigned') NOT NULL,
    PRIMARY KEY(user_id,record_id), FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  await sql`CREATE TABLE IF NOT EXISTS finance_positions (
    id VARCHAR(191) PRIMARY KEY, user_id VARCHAR(191) NOT NULL, name VARCHAR(150) NOT NULL,
    kind ENUM('account','card','loan','installment') NOT NULL, profile ENUM('PF','PJ','unassigned') NOT NULL,
    amount DECIMAL(14,2) NOT NULL, credit_limit DECIMAL(14,2) NOT NULL DEFAULT 0,
    payment DECIMAL(14,2) NOT NULL DEFAULT 0, due_date DATE, remaining INTEGER NOT NULL DEFAULT 0,
    payoff DECIMAL(14,2), updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
}
