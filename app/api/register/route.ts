import { type NextRequest, NextResponse } from 'next/server'
import bcrypt from 'bcryptjs'
import { getDB, initDB } from '@/lib/db'
import { isRateLimited, rateLimitClient } from '@/lib/rate-limit'
import { z } from 'zod'

const registerSchema = z.object({
  email: z.string().email('Email inválido').max(200),
  password: z.string().min(8, 'A senha deve ter pelo menos 8 caracteres').refine((password) => !bcrypt.truncates(password), 'A senha deve ter no máximo 72 bytes'),
})

export async function POST(req: NextRequest) {
  const ip = rateLimitClient(req.headers.get('x-financedash-client-ip'))
  try {
    if (await isRateLimited('register:' + ip, 5, 900_000)) {
      return NextResponse.json({ error: 'Muitas tentativas. Aguarde 15 minutos.' }, { status: 429 })
    }
  } catch {
    return NextResponse.json({ error: 'Cadastro temporariamente indisponível' }, { status: 503 })
  }

  try {
    const body = await req.json().catch(() => null)
    if (!body) return NextResponse.json({ error: 'Corpo inválido' }, { status: 400 })

    const parsed = registerSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0].message },
        { status: 400 }
      )
    }

    const { email, password } = parsed.data

    await initDB()
    const sql = getDB()

    const hash = await bcrypt.hash(password, 12)
    const id = crypto.randomUUID()

    const inserted = await sql`INSERT INTO users (id, email, password_hash) VALUES (${id}, ${email}, ${hash}) ON CONFLICT (email) DO NOTHING RETURNING id`
    if (!inserted.length) return NextResponse.json({ error: 'Este email já está cadastrado.' }, { status: 409 })

    return NextResponse.json({ success: true }, { status: 201 })
  } catch {
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
