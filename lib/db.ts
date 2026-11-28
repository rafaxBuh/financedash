import mysql, { type Pool, type ResultSetHeader } from 'mysql2/promise'
import bcrypt from 'bcryptjs'

let pool: Pool | undefined
export type DBRows = Record<string, any>[] & { affectedRows: number }
function getPool() {
  if (!pool) {
    const { DB_HOST, DB_USER, DB_PASSWORD, DB_NAME } = process.env
    if (!DB_HOST || !DB_USER || !DB_PASSWORD || !DB_NAME) throw new Error('Banco MySQL não configurado.')
    pool = mysql.createPool({ host: DB_HOST, port: Number(process.env.DB_PORT || 3306), user: DB_USER,
      password: DB_PASSWORD, database: DB_NAME, connectionLimit: 5, waitForConnections: true,
      timezone: 'Z', dateStrings: true, decimalNumbers: true, charset: 'utf8mb4', flags: ['-FOUND_ROWS'], multipleStatements: false })
  }
  return pool
}
// Template interpolations always become bound parameters, never SQL text.
export function getDB() {
  return async (parts: TemplateStringsArray, ...values: (string | number | boolean | Date | null | undefined)[]): Promise<DBRows> => {
    const query = parts.join('?')
    const [result] = await getPool().execute(query, values.map(v => v === undefined ? null : v))
    if (Array.isArray(result)) return Object.assign(result, { affectedRows: 0 }) as DBRows
    return Object.assign([], { affectedRows: (result as ResultSetHeader).affectedRows }) as DBRows
  }
}
let initialization: Promise<void> | undefined
export function initDB() {
  if (!initialization) initialization = initialize().catch(error => { initialization = undefined; throw error })
  return initialization
}
async function initialize() {
  const sql = getDB()
  await sql`CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(191) PRIMARY KEY, email VARCHAR(200) NOT NULL UNIQUE, password_hash VARCHAR(255) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  await sql`CREATE TABLE IF NOT EXISTS transactions (
    id VARCHAR(191) PRIMARY KEY, user_id VARCHAR(191), description VARCHAR(255) NOT NULL,
    amount DECIMAL(12,2) NOT NULL, type ENUM('income','expense') NOT NULL, category VARCHAR(100) NOT NULL,
    date DATE NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, deleted BOOLEAN NOT NULL DEFAULT FALSE,
    INDEX transactions_user_date (user_id, date), FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  await sql`CREATE TABLE IF NOT EXISTS categories (
    id VARCHAR(191) PRIMARY KEY, name VARCHAR(100) NOT NULL, type ENUM('income','expense') NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE KEY category_name_type(name,type)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  await sql`CREATE TABLE IF NOT EXISTS connected_accounts (
    id VARCHAR(191) PRIMARY KEY, user_id VARCHAR(191), item_id VARCHAR(191) NOT NULL UNIQUE,
    institution_name VARCHAR(200), last_synced_at TIMESTAMP NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  await sql`CREATE TABLE IF NOT EXISTS goals (
    id VARCHAR(191) PRIMARY KEY, user_id VARCHAR(191), name VARCHAR(100) NOT NULL,
    type ENUM('savings','expense_limit','income_target') NOT NULL, target_amount DECIMAL(12,2) NOT NULL,
    category VARCHAR(100), deadline DATE, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  await sql`CREATE TABLE IF NOT EXISTS goal_contributions (
    id VARCHAR(191) PRIMARY KEY, goal_id VARCHAR(191) NOT NULL, amount DECIMAL(12,2) NOT NULL,
    note VARCHAR(200), date DATE NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (goal_id) REFERENCES goals(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  await sql`CREATE TABLE IF NOT EXISTS recurring_transactions (
    id VARCHAR(191) PRIMARY KEY, user_id VARCHAR(191), description VARCHAR(255) NOT NULL,
    amount DECIMAL(12,2) NOT NULL, type ENUM('income','expense') NOT NULL, category VARCHAR(100) NOT NULL,
    frequency ENUM('daily','weekly','monthly','yearly') NOT NULL, start_date DATE NOT NULL, next_date DATE NOT NULL,
    end_date DATE, active BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  for (const [type, names] of Object.entries({ expense: ['Alimentação','Transporte','Saúde','Lazer','Moradia','Educação','Compras','Outros'], income: ['Salário','Freelance','Investimentos','Outros'] })) {
    for (const name of names) {
      const id = `${type}-${name.toLowerCase().replace(/\s/g, '-')}`
      await sql`INSERT INTO categories (id,name,type) VALUES (${id},${name},${type}) ON DUPLICATE KEY UPDATE id=id`
    }
  }
  const email = process.env.ADMIN_EMAIL, password = process.env.ADMIN_PASSWORD
  if (email && password) {
    const existing = await sql`SELECT id FROM users WHERE email=${email} LIMIT 1`
    if (!existing.length) {
      const hash = await bcrypt.hash(password,12)
      await sql`INSERT INTO users(id,email,password_hash) VALUES (${crypto.randomUUID()},${email},${hash}) ON DUPLICATE KEY UPDATE id=id`
    }
  }
}
