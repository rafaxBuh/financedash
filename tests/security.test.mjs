import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { registerHooks } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'

const db = new DatabaseSync(':memory:')
db.function('to_char', (value, _format) => value)
db.function('NOW', () => new Date().toISOString())
db.exec(
  "CREATE TABLE transactions (id TEXT PRIMARY KEY, user_id TEXT, description TEXT, amount REAL, type TEXT, category TEXT, date TEXT, created_at TEXT, deleted BOOLEAN DEFAULT FALSE);" +
  "CREATE TABLE goals (id TEXT PRIMARY KEY, user_id TEXT);" +
  "CREATE TABLE goal_contributions (id TEXT PRIMARY KEY, goal_id TEXT, amount REAL, note TEXT, date TEXT);" +
  "CREATE TABLE connected_accounts (id TEXT PRIMARY KEY, user_id TEXT, item_id TEXT, institution_name TEXT, last_synced_at TEXT, created_at TEXT);" +
  "CREATE TABLE auth_sessions (id TEXT PRIMARY KEY, user_id TEXT, expires_at TEXT);" +
  "CREATE TABLE pluggy_webhook_events (event_id TEXT PRIMARY KEY);" +
  "INSERT INTO transactions (id, user_id, description) VALUES ('a-tx','alice','alice only'), ('b-tx','bob','bob only'), ('legacy',NULL,'legacy');" +
  "INSERT INTO goals VALUES ('b-goal','bob');" +
  "INSERT INTO connected_accounts (id, user_id, item_id) VALUES ('b-account','bob','b-item'), ('legacy-account',NULL,'legacy-item');"
)

let actor = 'alice'
let remoteCalls = 0
let pluggyRef
globalThis.financeDashTest = {
  session: () => actor ? { userId: actor, error: null } :
    { userId: null, error: Response.json({}, { status: 401 }) },
  sql(parts, ...values) {
    const sql = parts.join('?').replaceAll('FOR KEY SHARE', '')
    return db.prepare(sql).all(...values)
  },
  pluggy: class {
    async fetchAccounts() { remoteCalls++; throw new Error('Unexpected remote fetch') }
    async fetchItem() { remoteCalls++; return { clientUserId: pluggyRef } }
    async createConnectToken(_, { clientUserId }) { return { accessToken: clientUserId } }
  },
}

const stubs = new Map(Object.entries({
  'bcryptjs': 'export default {}',
  'next-auth/jwt': 'export const decode = async ({ token }) => token',
  'next-auth/providers/credentials': 'export default (options) => options',
  'zod': 'export const z = { object: () => ({ safeParse: data => ({ success: true, data }) }), uuid: () => ({ optional() {} }), string: () => ({ min() { return this }, max() { return this } }) }',
  './rate-limit': 'export const isRateLimited = async () => false; export const rateLimitClient = () => "unknown"',
  'next/server': 'export const NextResponse = Response',
  'date-fns': 'export const format = () => ""; export const subMonths = () => new Date()',
  'pluggy-sdk': 'export const PluggyClient = globalThis.financeDashTest.pluggy',
  '@/lib/api-auth': 'export const requireSession = globalThis.financeDashTest.session',
  '@/lib/db': 'export const getDB = () => globalThis.financeDashTest.sql; export const initDB = async () => {}',
  './db': 'export const getDB = () => globalThis.financeDashTest.sql; export const initDB = async () => {}',
  '@/lib/rate-limit': 'export const isRateLimited = async () => false',
  '@/lib/validate': 'const schema = { safeParse: data => ({ success: true, data }) }; ' +
    'export const transactionSchema = schema, pluggyAccountSchema = schema, goalContributionSchema = schema; ' +
    'export const safeId = () => crypto.randomUUID()',
}))
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (stubs.has(specifier)) {
      return { url: 'data:text/javascript,' + encodeURIComponent(stubs.get(specifier)), shortCircuit: true }
    }
    if (specifier.startsWith('@/')) return next(new URL('../' + specifier.slice(2) + '.ts', import.meta.url).href, context)
    return next(specifier, context)
  },
})

const transactions = await import('../app/api/transactions/route.ts')
const transaction = await import('../app/api/transactions/[id]/route.ts')
const goal = await import('../app/api/goals/[id]/route.ts')
const contribution = await import('../app/api/goals/[id]/contributions/route.ts')
const accounts = await import('../app/api/pluggy/accounts/route.ts')
const account = await import('../app/api/pluggy/accounts/[itemId]/route.ts')
const connect = await import('../app/api/pluggy/connect-token/route.ts')
const sync = await import('../app/api/pluggy/sync/route.ts')
const { syncItem, pluggyUserReference } = await import('../lib/pluggy.ts')
const { verifyPluggySignature, verifyWebhookAuthorization } = await import('../lib/pluggy-signature.ts')
const { authOptions } = await import('../lib/auth.ts')
const sessions = await import('../app/api/sessions/route.ts')
const webhook = await import('../app/api/webhooks/pluggy/route.ts')
hooks.deregister()

function json(body) {
  return new Request('http://localhost', { method: 'POST', body: JSON.stringify(body) })
}

test('SELECT returns only the authenticated tenant, including exclusion of legacy rows', async () => {
  assert.deepEqual((await (await transactions.GET()).json()).map(({ id }) => id), ['a-tx'])
  assert.deepEqual(await (await accounts.GET()).json(), [])
  actor = null
  try {
    assert.equal((await transactions.GET()).status, 401)
  } finally {
    actor = 'alice'
  }
})

test('INSERT uses the session and contribution INSERT cannot reference another tenant', async () => {
  const response = await transactions.POST(json({
    description: 'own', amount: 12, type: 'expense', category: 'Outros', date: '2026-11-27', userId: 'bob',
  }))
  assert.equal(response.status, 201)
  const { id } = await response.json()
  assert.equal(db.prepare('SELECT user_id FROM transactions WHERE id = ?').get(id).user_id, 'alice')
  assert.equal((await contribution.POST(json({ amount: 25, note: null }), { params: { id: 'b-goal' } })).status, 404)
  assert.equal(db.prepare('SELECT COUNT(*) AS total FROM goal_contributions').get().total, 0)
})

test('UPDATE and DELETE cannot affect another tenant', async () => {
  assert.equal((await transaction.DELETE(null, { params: { id: 'b-tx' } })).status, 404)
  assert.equal((await goal.DELETE(null, { params: { id: 'b-goal' } })).status, 404)
  assert.equal((await account.DELETE(null, { params: { itemId: 'b-item' } })).status, 404)
  assert.equal(db.prepare("SELECT deleted FROM transactions WHERE id = 'b-tx'").get().deleted, 0)
  assert.ok(db.prepare("SELECT id FROM goals WHERE id = 'b-goal'").get())
  assert.ok(db.prepare("SELECT id FROM connected_accounts WHERE id = 'b-account'").get())
  assert.equal((await transaction.DELETE(null, { params: { id: 'a-tx' } })).status, 200)
})

test('Pluggy token ignores frontend identity, account registration requires proof, sync rejects foreign items before remote fetch', async () => {
  process.env.PLUGGY_USER_REFERENCE_SECRET = 'unit-test-key-with-32-characters-only'
  const { accessToken } = await (await connect.POST(json({ clientUserId: 'bob' }))).json()
  assert.equal(accessToken, pluggyUserReference('alice'))
  pluggyRef = pluggyUserReference('bob')
  assert.equal((await accounts.POST(json({ itemId: 'b-item', userId: 'bob' }))).status, 404)

  const before = remoteCalls
  assert.equal((await (await sync.POST()).json()).imported, 0)
  assert.equal(await syncItem('b-item', 'alice'), 0)
  assert.equal(await syncItem('legacy-item', 'alice'), 0)
  assert.equal(remoteCalls, before)
})

test('Pluggy HMAC authenticates raw bytes, rejects tampering and expiration, and supports key rotation', () => {
  const seconds = 1_800_000_000
  const body = Buffer.from('{"eventId":"1","label":"ação"}')
  const digest = createHmac('sha256', 'old-key').update(seconds + '.').update(body).digest('hex')
  const signature = 't=' + seconds + ',v1=' + digest
  assert.equal(verifyPluggySignature(body, signature, ['new-key', 'old-key'], seconds * 1000), true)
  assert.equal(verifyPluggySignature(body, signature, [], seconds * 1000), false)
  assert.equal(verifyWebhookAuthorization('Bearer old-key', ['new-key', 'old-key']), true)
  assert.equal(verifyWebhookAuthorization('Bearer wrong', ['new-key']), false)
  assert.equal(verifyWebhookAuthorization(null, ['new-key']), false)
  assert.equal(verifyPluggySignature(body, signature, ['old-key'], (seconds + 301) * 1000), false)
  assert.equal(verifyPluggySignature(body, signature, ['old-key'], (seconds - 301) * 1000), false)
  assert.equal(verifyPluggySignature(Buffer.from('{}'), signature, ['old-key'], seconds * 1000), false)
})

test('revoking one session blocks its token while preserving other sessions', async () => {
  const expiresAt = new Date(Date.now() + 60_000).toISOString()
  const insert = db.prepare('INSERT INTO auth_sessions VALUES (?, ?, ?)')
  for (const [id, user] of [['first','alice'], ['second','alice'], ['foreign','bob']]) {
    insert.run(id, user, expiresAt)
  }
  const first = { sid: 'first', sub: 'alice' }
  const second = { sid: 'second', sub: 'alice' }
  assert.ok(await authOptions.jwt.decode({ token: first }))
  assert.equal((await sessions.DELETE(json({ id: 'foreign' }))).status, 404)
  assert.equal((await sessions.DELETE(json({ id: 'first' }))).status, 200)
  assert.equal(await authOptions.jwt.decode({ token: first }), null)
  assert.ok(await authOptions.jwt.decode({ token: second }))
  assert.ok(await authOptions.jwt.decode({ token: { sid: 'foreign', sub: 'bob' } }))
})

test('webhook requires configuration, authorization, a signature and the expected application', async () => {
  process.env.PLUGGY_CLIENT_ID = 'own-application'
  delete process.env.PLUGGY_WEBHOOK_SECRET
  delete process.env.PLUGGY_WEBHOOK_HEADER_TOKEN
  assert.equal((await webhook.POST(json({}))).status, 503)

  process.env.PLUGGY_WEBHOOK_SECRET = 'test-signing-key'
  process.env.PLUGGY_WEBHOOK_HEADER_TOKEN = 'test-header-token'
  assert.equal((await webhook.POST(json({}))).status, 401)
  const signed = (clientId) => {
    const body = JSON.stringify({ clientId, event: 'item/updated', eventId: 'one' })
    const t = Math.floor(Date.now() / 1000)
    const digest = createHmac('sha256', 'test-signing-key').update(t + '.').update(body).digest('hex')
    return new Request('http://localhost', {
      method: 'POST', body, headers: {
        authorization: 'Bearer test-header-token',
        'x-pluggy-signature': 't=' + t + ',v1=' + digest,
      },
    })
  }
  assert.equal((await webhook.POST(signed('different-application'))).status, 401)
  assert.equal((await webhook.POST(signed('own-application'))).status, 200)
})

test('a previously committed webhook event skips a second remote read', async () => {
  db.prepare('INSERT INTO pluggy_webhook_events VALUES (?)').run('processed-event')
  const before = remoteCalls
  assert.equal(await syncItem('b-item', 'bob', 'processed-event'), 0)
  assert.equal(remoteCalls, before)
})
