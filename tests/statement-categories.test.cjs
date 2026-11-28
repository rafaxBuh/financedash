const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'), path = require('node:path'), Module = require('node:module'), ts = require('typescript')
const filename = path.resolve(__dirname, '../lib/statement-categories.ts')
const mod = new Module(filename, module)
mod.filename = filename
mod.paths = Module._nodeModulePaths(path.dirname(filename))
mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017 } }).outputText, filename)
const { categorizeStatement, statementCategoryOptions, bankAccountLabel } = mod.exports

test('Belvo category hierarchies become Portuguese and the specific subcategory wins', () => {
  assert.equal(categorizeStatement('Food & Groceries', 'Lançamento', 'expense'), 'Alimentação')
  assert.equal(categorizeStatement(['Income & Payments', 'Salary'], 'Lançamento', 'income'), 'Salário')
  assert.equal(categorizeStatement('Credits & Loans > Credit Card', 'Lançamento', 'expense'), 'Fatura do cartão')
  assert.equal(categorizeStatement({ category: 'Home & Life', subcategory: 'Pharmacies' }, 'Lançamento', 'expense'), 'Saúde')
  assert.equal(categorizeStatement('BANK_FEES', 'Lançamento', 'expense'), 'Tarifas bancárias')
  assert.equal(categorizeStatement('Cuidados pessoais', 'Lançamento', 'expense'), 'Cuidados pessoais')
  assert.equal(categorizeStatement('Pets', 'Lançamento', 'expense'), 'Animais de estimação')
  assert.equal(categorizeStatement('Pet Supplies', 'Lançamento', 'expense'), 'Animais de estimação')
})

test('unknown bank descriptions require review without exposing raw English as a category', () => {
  for (const source of ['UNKNOWN', 'Uncategorized bank data', null, undefined, { unrelated: 'Food' }]) {
    assert.equal(categorizeStatement(source, 'JOAO DA SILVA', 'expense'), 'A revisar')
  }
  assert.equal(categorizeStatement('Outros', 'SUPERMERCADO BOM PREÇO', 'expense'), 'Alimentação')
  assert.equal(categorizeStatement('Outros', 'JOAO DA SILVA', 'expense'), 'Outros')
})

test('Pix and transfers describe the transfer method without guessing the counterparty purpose', () => {
  assert.equal(categorizeStatement(null, 'PIX recebido MARIA', 'income'), 'Transferências')
  assert.equal(categorizeStatement(null, 'PIX enviado JOAO', 'expense'), 'Transferências')
  assert.equal(categorizeStatement(null, 'Transferência recebida', 'income'), 'Transferências')
  assert.equal(categorizeStatement(null, 'PIX FARMÁCIA CENTRAL', 'expense'), 'Saúde')
  assert.equal(categorizeStatement('Transfers', 'PIX FARMÁCIA CENTRAL', 'expense'), 'Saúde')
  assert.equal(categorizeStatement('Transferências', 'PIX SUPERMERCADO BOM PREÇO', 'expense'), 'Alimentação')
  assert.equal(categorizeStatement('Transfers', 'PIX recebido MARIA', 'income'), 'Transferências')
  assert.equal(categorizeStatement('Transferências', 'JOAO DA SILVA', 'expense'), 'Transferências')
})

test('description rules handle accents and priority while avoiding partial-name matches', () => {
  assert.equal(categorizeStatement(null, 'UBER EATS', 'expense'), 'Alimentação')
  assert.equal(categorizeStatement(null, 'UBER TRIP', 'expense'), 'Transporte')
  assert.equal(categorizeStatement(null, 'FARMÁCIA', 'expense'), 'Saúde')
  assert.equal(categorizeStatement(null, 'CONDOMÍNIO RESIDENCIAL', 'expense'), 'Moradia')
  assert.equal(categorizeStatement(null, 'CLÍNICA VETERINÁRIA', 'expense'), 'Animais de estimação')
  for (const description of ['TUBERCULINA', 'PIXEIS DESIGN', 'DOCENTE', 'MARIA DAS DORES']) {
    assert.equal(categorizeStatement(null, description, 'expense'), 'A revisar', description)
  }
})

test('direction protects salary classification and generic incoming payments stay unspecific', () => {
  assert.equal(categorizeStatement(null, 'PAGAMENTO SALÁRIO', 'income'), 'Salário')
  assert.equal(categorizeStatement(null, 'PAGAMENTO SALÁRIO', 'expense'), 'A revisar')
  assert.equal(categorizeStatement('Income & Payments', 'Crédito em conta', 'income'), 'Recebimentos')
  assert.equal(categorizeStatement('Income & Payments', 'Débito em conta', 'expense'), 'Pagamentos')
  assert.equal(categorizeStatement('Income & Payments', 'PAGAMENTO SALÁRIO', 'income'), 'Salário')
})

test('all inferred labels can be selected for manual correction and account types stay distinct', () => {
  for (const type of ['income', 'expense']) {
    const options = statementCategoryOptions(type)
    assert.equal(new Set(options).size, options.length)
    for (const [source, description] of [[['Credits & Loans', 'Credit Card'], ''], [null, 'PIX'], ['Other', ''], ['Income & Payments', ''], ['Food & Groceries', '']]) {
      assert.ok(options.includes(categorizeStatement(source, description, type)))
    }
  }
  assert.equal(bankAccountLabel('CHECKING_ACCOUNT'), 'Conta corrente')
  assert.equal(bankAccountLabel('CREDIT_CARD'), 'Cartão de crédito')
  assert.equal(bankAccountLabel('LOAN_ACCOUNT'), 'Empréstimo')
  assert.equal(bankAccountLabel('UNKNOWN_FOREIGN_TYPE'), 'Conta bancária')
})
