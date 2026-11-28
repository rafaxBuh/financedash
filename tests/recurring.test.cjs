const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'), path = require('node:path'), Module = require('node:module'), ts = require('typescript')
const filename = path.resolve(__dirname, '../lib/recurring.ts')
const today = '2026-11-28'
const recurring = (id, user_id, extra = {}) => ({ id, user_id, description: `Conta ${id}`, amount: 100, type: 'expense', category: 'Moradia', frequency: 'daily', next_date: today, end_date: null, active: true, ...extra })
const result = (rows = [], affectedRows = 0) => Object.assign(rows, { affectedRows })

// A small stateful database model makes concurrent reads observe the same
// occurrence while enforcing the tenant/date predicates on later writes.
function fixture(records, simultaneousReads = 0) {
  const schedules = new Map(records.map(row => [row.id, { ...row }]))
  const transactions = new Map()
  let readCount = 0, release
  const barrier = simultaneousReads ? new Promise(resolve => { release = resolve }) : null
  const execute = async (parts, ...values) => {
    const query = parts.join('?').replace(/\s+/g, ' ').trim()
    if (query.startsWith('SELECT')) {
      assert.match(query, /WHERE user_id = \? AND active = TRUE/)
      const [userId, cutoff] = values
      const due = [...schedules.values()].filter(row => row.user_id === userId && row.active && row.next_date <= cutoff).map(row => ({ ...row }))
      if (barrier) { if (++readCount === simultaneousReads) release(); await barrier }
      return result(due)
    }
    if (query.startsWith('INSERT INTO transactions')) {
      const [id, userId, description, amount, type, category, date] = values
      if (transactions.has(id)) {
        if (!query.includes('ON DUPLICATE KEY UPDATE')) throw Error('duplicate occurrence')
        return result()
      }
      transactions.set(id, { id, userId, description, amount, type, category, date })
      return result([], 1)
    }
    if (query.startsWith('UPDATE recurring_transactions')) {
      assert.match(query, /WHERE id = \? AND user_id = \? AND next_date = \? AND active = TRUE/)
      const advances = query.includes('SET next_date = ?')
      const [next, id, userId, previous] = advances ? values : [null, ...values]
      const row = schedules.get(id)
      if (!row || row.user_id !== userId || row.next_date !== previous || !row.active) return result()
      if (advances) row.next_date = next
      if (query.includes('active = FALSE')) row.active = false
      return result([], 1)
    }
    throw Error(`Unexpected query: ${query}`)
  }
  return { execute, schedules, transactions }
}
function load(execute) {
  const mod = new Module(filename, module)
  mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename))
  const original = mod.require.bind(mod)
  mod.require = name => name === './db' ? { getDB: () => execute } : name === './finance' ? { todayKey: () => today } : original(name)
  mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, filename)
  return mod.exports.processDueRecurring
}

test('concurrent page loads realize one occurrence once and leave another tenant untouched', async () => {
  const db = fixture([recurring('rent', 'owner-a'), recurring('private', 'owner-b', { next_date: '2026-11-27' })], 2)
  const process = load(db.execute)
  await Promise.all([process('owner-a'), process('owner-a')])
  assert.equal(db.transactions.size, 1)
  const [transaction] = db.transactions.values()
  assert.equal(transaction.userId, 'owner-a'); assert.equal(transaction.date, today)
  assert.equal(db.schedules.get('rent').next_date, '2026-11-29')
  assert.equal(db.schedules.get('private').next_date, '2026-11-27')
  assert.equal(db.schedules.get('private').active, true)
})

test('two tenants can realize their own due occurrences concurrently without sharing transaction identities', async () => {
  const db = fixture([recurring('a', 'owner-a'), recurring('b', 'owner-b')], 2)
  const process = load(db.execute)
  await Promise.all([process('owner-a'), process('owner-b')])
  assert.equal(db.transactions.size, 2)
  assert.deepEqual([...db.transactions.values()].map(row => row.userId).sort(), ['owner-a', 'owner-b'])
  assert.equal(db.schedules.get('a').next_date, '2026-11-29')
  assert.equal(db.schedules.get('b').next_date, '2026-11-29')
})

test('the final allowed date is realized once, expired occurrences are skipped, and future dates stay scheduled', async () => {
  const db = fixture([
    recurring('last', 'owner', { end_date: today }),
    recurring('expired', 'owner', { end_date: '2026-11-27' }),
    recurring('future', 'owner', { next_date: '2026-11-29' }),
  ])
  const process = load(db.execute)
  await process('owner'); await process('owner')
  assert.equal(db.transactions.size, 1)
  assert.equal([...db.transactions.values()][0].description, 'Conta last')
  assert.equal(db.schedules.get('last').active, false)
  assert.equal(db.schedules.get('expired').active, false)
  assert.equal(db.schedules.get('future').next_date, '2026-11-29')
  assert.equal(db.schedules.get('future').active, true)
})

test('missing ownership and database failures cannot silently present a successful realization', async () => {
  const process = load(async () => { throw Error('database unavailable') })
  await assert.rejects(process(''), /Usuário inválido/)
  await assert.rejects(process('owner'), /database unavailable/)
})
