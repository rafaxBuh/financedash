import { getDB, initDB } from './db'
export async function initFinanceDB() {
  await initDB()
  const sql = getDB()
  await sql`CREATE TABLE IF NOT EXISTS finance_profiles (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, record_id TEXT NOT NULL, profile TEXT NOT NULL CHECK (profile IN ('PF', 'PJ', 'unassigned')), PRIMARY KEY(user_id, record_id))`
  await sql`CREATE TABLE IF NOT EXISTS finance_positions (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('account', 'card', 'loan', 'installment')),
    profile TEXT NOT NULL CHECK (profile IN ('PF', 'PJ', 'unassigned')),
    amount NUMERIC(14,2) NOT NULL, credit_limit NUMERIC(14,2) NOT NULL DEFAULT 0,
    payment NUMERIC(14,2) NOT NULL DEFAULT 0, due_date DATE,
    remaining INTEGER NOT NULL DEFAULT 0, payoff NUMERIC(14,2), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`
}
