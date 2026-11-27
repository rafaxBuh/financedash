import { getDB } from './db'

export async function ensureDefaultCategories(userId: string) {
  const sql = getDB()
  await sql`
    WITH initialized AS (
      INSERT INTO category_defaults_initialized (user_id) VALUES (${userId})
      ON CONFLICT DO NOTHING RETURNING user_id
    )
    INSERT INTO categories (id, user_id, name, type)
    SELECT gen_random_uuid()::text, initialized.user_id, defaults.name, defaults.type
    FROM initialized CROSS JOIN (VALUES
      ('Alimentação', 'expense'), ('Transporte', 'expense'), ('Saúde', 'expense'),
      ('Lazer', 'expense'), ('Moradia', 'expense'), ('Educação', 'expense'),
      ('Compras', 'expense'), ('Outros', 'expense'), ('Salário', 'income'),
      ('Freelance', 'income'), ('Investimentos', 'income'), ('Outros', 'income')
    ) AS defaults(name, type)
    ON CONFLICT (user_id, name, type) DO NOTHING
  `
}
