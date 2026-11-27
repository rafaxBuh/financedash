import { createHash } from 'node:crypto'

const increment = "local n = redis.call('INCR', KEYS[1]); if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]); end; return n"

export async function isRateLimited(key: string, limit: number, windowMs: number) {
  const url = process.env.UPSTASH_REDIS_REST_URL
  const token = process.env.UPSTASH_REDIS_REST_TOKEN
  if (!url?.startsWith('https://') || !token) throw new Error('Upstash indisponível')

  const digest = createHash('sha256').update(key).digest('hex')
  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(['EVAL', increment, 1, 'financedash:v1:' + digest, windowMs]),
    cache: 'no-store',
    signal: AbortSignal.timeout(3000),
  })
  if (!response.ok) throw new Error('Upstash indisponível')
  const { result } = await response.json()
  if (!Number.isSafeInteger(result) || result < 1) throw new Error('Resposta inválida do Upstash')
  return result > limit
}

export function rateLimitClient(value: string | null | undefined) {
  // The ingress must overwrite this header before forwarding to the app.
  return value?.trim().slice(0, 128) || 'unknown'
}
