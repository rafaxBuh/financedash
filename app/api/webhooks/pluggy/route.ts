import { type NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getDB, initDB } from '@/lib/db'
import { syncItem } from '@/lib/pluggy'
import { verifyPluggySignature, verifyWebhookAuthorization } from '@/lib/pluggy-signature'

const eventSchema = z.object({
  clientId: z.string(),
  eventId: z.string().min(1).max(200),
  event: z.string(),
  itemId: z.uuid().optional(),
})

export async function POST(req: NextRequest) {
  const { PLUGGY_CLIENT_ID, PLUGGY_WEBHOOK_SECRET, PLUGGY_WEBHOOK_SECRET_PREVIOUS } = process.env
  const { PLUGGY_WEBHOOK_HEADER_TOKEN, PLUGGY_WEBHOOK_HEADER_TOKEN_PREVIOUS } = process.env
  if (!PLUGGY_CLIENT_ID || !PLUGGY_WEBHOOK_SECRET || !PLUGGY_WEBHOOK_HEADER_TOKEN) {
    return NextResponse.json({ error: 'Webhook indisponível' }, { status: 503 })
  }

  const authorization = [PLUGGY_WEBHOOK_HEADER_TOKEN]
  if (PLUGGY_WEBHOOK_HEADER_TOKEN_PREVIOUS) authorization.push(PLUGGY_WEBHOOK_HEADER_TOKEN_PREVIOUS)
  if (!verifyWebhookAuthorization(req.headers.get('authorization'), authorization)) {
    return NextResponse.json({ error: 'Autorização inválida' }, { status: 401 })
  }

  const body = Buffer.from(await req.arrayBuffer())
  const secrets = [PLUGGY_WEBHOOK_SECRET]
  if (PLUGGY_WEBHOOK_SECRET_PREVIOUS) secrets.push(PLUGGY_WEBHOOK_SECRET_PREVIOUS)
  if (!verifyPluggySignature(body, req.headers.get('x-pluggy-signature'), secrets)) {
    return NextResponse.json({ error: 'Assinatura inválida' }, {
      status: PLUGGY_WEBHOOK_SECRET_PREVIOUS ? 503 : 401,
    })
  }

  const payload = await new Response(body.toString('utf8')).json().catch(() => null)
  const parsed = eventSchema.safeParse(payload)
  if (!parsed.success) return NextResponse.json({ error: 'Evento inválido' }, { status: 400 })

  const { clientId, eventId, event, itemId } = parsed.data
  if (clientId !== PLUGGY_CLIENT_ID) return NextResponse.json({ error: 'Aplicação inválida' }, { status: 401 })

  if (itemId && (event === 'item/created' || event === 'item/updated')) {
    try {
      await initDB()
      const accounts = await getDB()`
        SELECT user_id FROM connected_accounts WHERE item_id = ${itemId} AND user_id IS NOT NULL
      `
      if (accounts.length) await syncItem(itemId, accounts[0].user_id as string, eventId)
    } catch {
      return NextResponse.json({ error: 'Falha temporária de sincronização' }, { status: 503 })
    }
  }

  return NextResponse.json({ received: true })
}
