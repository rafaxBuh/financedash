import type { NeonQueryFunction } from '@neondatabase/serverless'

export async function tenantMigration(sql: NeonQueryFunction<false, false>) {
  await sql.transaction([
    sql`SELECT pg_advisory_xact_lock(6915734001)`,
    sql`ALTER TABLE connected_accounts ADD COLUMN IF NOT EXISTS user_id TEXT REFERENCES users(id) ON DELETE CASCADE`,
    sql`ALTER TABLE categories ADD COLUMN IF NOT EXISTS user_id TEXT REFERENCES users(id) ON DELETE CASCADE`,
    sql`ALTER TABLE categories DROP CONSTRAINT IF EXISTS categories_name_type_key`,
    sql`CREATE UNIQUE INDEX IF NOT EXISTS categories_owner_name_type ON categories (user_id, name, type)`,
    sql`CREATE INDEX IF NOT EXISTS connected_accounts_owner_idx ON connected_accounts (user_id)`,
    sql`CREATE INDEX IF NOT EXISTS transactions_owner_idx ON transactions (user_id)`,
    sql`CREATE INDEX IF NOT EXISTS goals_owner_idx ON goals (user_id)`,
    sql`CREATE INDEX IF NOT EXISTS recurring_transactions_owner_idx ON recurring_transactions (user_id)`,
    sql`CREATE INDEX IF NOT EXISTS goal_contributions_goal_idx ON goal_contributions (goal_id)`,
    sql`CREATE TABLE IF NOT EXISTS category_defaults_initialized (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE)`,
    sql`CREATE TABLE IF NOT EXISTS auth_sessions (id UUID PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TIMESTAMPTZ NOT NULL)`,
    sql`CREATE INDEX IF NOT EXISTS auth_sessions_owner_idx ON auth_sessions (user_id, expires_at)`,
    sql`CREATE TABLE IF NOT EXISTS pluggy_webhook_events (event_id TEXT PRIMARY KEY, processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
  ])
}
