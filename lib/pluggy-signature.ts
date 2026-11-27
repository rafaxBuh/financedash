import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

export function verifyPluggySignature(body: Buffer, signature: string | null, secrets: string[], now = Date.now()) {
  const match = signature?.match(/^t=(\d{1,12}),\s*v1=([a-f0-9]{64})$/)
  if (!match || Math.abs(Math.floor(now / 1000) - Number(match[1])) > 300) return false
  const received = Buffer.from(match[2], 'hex')
  return secrets.some((secret) => {
    const expected = createHmac('sha256', secret).update(match[1] + '.').update(body).digest()
    return timingSafeEqual(expected, received)
  })
}

export function verifyWebhookAuthorization(header: string | null, secrets: string[]) {
  if (!header?.startsWith('Bearer ')) return false
  const digest = (value: string) => createHash('sha256').update(value).digest()
  const received = digest(header.slice(7))
  return secrets.some((secret) => timingSafeEqual(digest(secret), received))
}
