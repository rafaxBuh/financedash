type Direction = 'income' | 'expense'
type CategoryLabel = string | Record<Direction, string>

const expenseCategories = [
  'Alimentação', 'Transporte', 'Saúde', 'Lazer', 'Moradia', 'Educação',
  'Compras', 'Serviços', 'Assinaturas', 'Impostos', 'Tarifas bancárias',
  'Empréstimos', 'Fatura do cartão', 'Transferências', 'Investimentos',
  'Seguros', 'Viagens', 'Doações', 'Saques', 'Animais de estimação', 'Cuidados pessoais',
  'Casa e cuidados pessoais', 'Pagamentos',
] as const
const incomeCategories = [
  'Salário', 'Trabalho autônomo', 'Aposentadoria', 'Benefícios', 'Vendas',
  'Recebimentos', 'Reembolsos', 'Depósitos',
] as const

/** Keep every possible translated label selectable, with the usual direction first. */
export function statementCategoryOptions(type: Direction): string[] {
  return [...new Set([
    ...(type === 'income' ? [...incomeCategories, ...expenseCategories] : [...expenseCategories, ...incomeCategories]),
    'Outros', 'A revisar',
  ])]
}

function key(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[_-]/g, ' ').replace(/&/g, ' and ').replace(/\s+/g, ' ').trim()
}

const labels = new Map<string, CategoryLabel>()
function aliases(label: CategoryLabel, ...values: string[]) {
  for (const value of values) labels.set(key(value), label)
}
for (const label of [...expenseCategories, ...incomeCategories, 'Outros', 'A revisar']) aliases(label, label)

// Belvo category/subcategory labels. These are translations, not inferred purposes.
aliases('Alimentação', 'Food & Groceries', 'Food and Drink', 'Groceries', 'Restaurants', 'Bakery & Coffee', 'Convenience Store', 'Delivery', 'Alcohol & Tobacco', 'Food', 'Supermercado', 'Restaurantes')
aliases('Moradia', 'Bills & Utilities', 'Electricity & Energy', 'Rent', 'Telecommunications', 'Water', 'Utilities', 'Housing', 'Aluguel', 'Contas da casa')
aliases('Empréstimos', 'Credits & Loans', 'Loans', 'Loan', 'Instalment', 'Installment', 'Mortgage', 'Pay Advance', 'Personal', 'Auto', 'Financiamento', 'Parcelamento')
aliases('Fatura do cartão', 'Credit Card', 'Credit Card Payment', 'Pagamento de fatura')
aliases('Tarifas bancárias', 'Fees & Charges', 'Bank Fees', 'Interest & Charges', 'Fees', 'Tarifas', 'Encargos')
aliases('Reembolsos', 'Chargeback', 'Refund', 'Refunds', 'Reembolso', 'Estorno')
aliases('Casa e cuidados pessoais', 'Home & Life')
aliases('Cuidados pessoais', 'Hair & Beauty', 'Gyms & Fitness', 'Beleza', 'Academia')
aliases('Saúde', 'Health', 'Pharmacies', 'Healthcare', 'Farmácia', 'Farmacias')
aliases('Educação', 'Education', 'Tuition', 'Cursos')
aliases('Compras', 'Personal Shopping', 'Shopping', 'Home Decor & Appliances', 'Clothing & Accessories', 'Department Store', 'Electronics', 'E-commerce', 'Gifts', 'Office Supplies', 'Compras pessoais')
aliases('Serviços', 'Professional Services', 'Laundry & Dry Cleaning', 'Apps, Software and Cloud Services', 'Services', 'Serviços profissionais')
aliases('Animais de estimação', 'Veterinary Services', 'Pet Supplies', 'Pets')
aliases({ income: 'Recebimentos', expense: 'Pagamentos' }, 'Income & Payments', 'Income', 'Payments')
aliases({ income: 'Salário', expense: 'Pagamentos' }, 'Salary', 'Payroll', 'Salario')
aliases('Trabalho autônomo', 'Freelance', 'Freelancing', 'Autônomo')
aliases('Aposentadoria', 'Retirement', 'Pension', 'Pensão')
aliases('Benefícios', 'Government', 'Benefits', 'Auxílios')
aliases('Seguros', 'Insurance', 'Home Insurance', 'Auto Insurance', 'Health & Life Insurance')
aliases('Investimentos', 'Investments & Savings', 'Investments', 'Savings', 'Fixed income', 'Equity', 'Investment Funds', 'Derivatives', 'Cryptocurrencies', 'Interest', 'Rendimentos', 'Aplicações')
aliases('Lazer', 'Online Platforms & Leisure', 'Entertainment', 'Leisure', 'Events, Parks and Museums', 'Gambling', 'Gaming', 'Lottery', 'Movie & Audio', 'Books & News', 'Bars & Nightclubs')
aliases('Assinaturas', 'Subscriptions', 'Subscription', 'Streaming')
aliases('Impostos', 'Taxes', 'Tax', 'Auto Tax & Fees', 'Government Fees', 'Income Tax', 'Real Estate Tax & Fees', 'Tax Return', 'Tributos')
aliases('Doações', 'Donation', 'Donations')
aliases('Transferências', 'Transfers', 'Transfer', 'Bank Transfer', 'Pix', 'TED', 'DOC', 'Transferência')
aliases('Transporte', 'Transport & Travel', 'Transport', 'Transportation', 'Auto Expenses', 'Gas', 'Parking & Tolls', 'Public Transit', 'Taxis & Rideshares', 'Combustível')
aliases('Viagens', 'Travel', 'Accommodation', 'Auto Rental', 'Flights', 'Mileage Programs', 'Hospedagem')
aliases('Saques', 'Withdrawal & ATM', 'Withdrawal', 'Cash Withdrawal', 'Saque')
aliases('Depósitos', 'Deposits', 'Deposit', 'Depósito')
aliases('Outros', 'Other', 'Others', 'Miscellaneous')

/** Accept a source label, a hierarchy, or [category, subcategory]. */
function sourceLabels(value: unknown): string[] {
  if (typeof value === 'string') return value.split(/\s*(?:>|\||\/|::)\s*/).map(label => label.trim()).filter(Boolean)
  if (Array.isArray(value)) return value.flatMap(sourceLabels)
  if (value && typeof value === 'object') {
    const object = value as Record<string, unknown>
    return [object.category, object.name, object.label, object.subcategory].flatMap(sourceLabels)
  }
  return []
}

function fromDescription(description: string, type: Direction): string | null {
  const text = key(description).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ')
  // Specific merchant/purpose evidence precedes transfer/payment method evidence.
  // Uber Eats must not become a ride, and a generic Pix never becomes salary.
  if (/\b(?:uber eats|ifood|supermercados?|hipermercados?|restaurantes?|lanchonetes?|padarias?|acougues?|hortifruti|pizzaria|mercado municipal)\b/.test(text)) return 'Alimentação'
  if (/\b(?:farmacias?|drogarias?|drogasil|drogaraia|raia drogasil|laboratorio|hospital|clinica medica)\b/.test(text)) return 'Saúde'
  if (/\b(?:uber|99 taxi|99app|taxi|pedagio|estacionamento|posto de combustivel|posto de gasolina|combustivel|bilhete unico)\b/.test(text)) return 'Transporte'
  if (/\b(?:netflix|spotify|disney plus|hbo max|prime video|assinatura|mensalidade streaming)\b/.test(text)) return 'Assinaturas'
  if (/\b(?:pagamento|pgto|pag|quitacao) (?:da |de )?fatura\b|\bfatura (?:do )?cartao\b/.test(text)) return 'Fatura do cartão'
  if (/\b(?:emprestimo|financiamento|parcela de emprestimo)\b/.test(text)) return 'Empréstimos'
  if (/\b(?:tarifa bancaria|tarifa pacote|cesta de servicos|anuidade cartao|taxa de manutencao)\b/.test(text)) return 'Tarifas bancárias'
  if (/\b(?:iptu|ipva|irpf|darf|das mei|imposto de renda|pagamento de imposto)\b/.test(text)) return 'Impostos'
  if (/\b(?:aluguel|condominio|conta de luz|energia eletrica|conta de agua|saneamento|conta de internet)\b/.test(text)) return 'Moradia'
  if (/\b(?:mensalidade escolar|mensalidade faculdade|material escolar|curso de|universidade)\b/.test(text)) return 'Educação'
  if (/\b(?:pet shop|petshop|veterinari[oa]|clinica veterinaria)\b/.test(text)) return 'Animais de estimação'
  if (/\b(?:aplicacao financeira|resgate de investimento|resgate aplicacao|rendimento de|rendimento pago|rendimento liquido|tesouro direto|cdb|lc[ai]|fundo de investimento)\b/.test(text)) return 'Investimentos'
  if (type === 'income' && /\b(?:salario|folha de pagamento|proventos salario)\b/.test(text)) return 'Salário'
  if (type === 'income' && /\b(?:aposentadoria|beneficio inss|pagamento inss)\b/.test(text)) return 'Aposentadoria'
  if (type === 'income' && /\b(?:bolsa familia|auxilio brasil|seguro desemprego|auxilio emergencial)\b/.test(text)) return 'Benefícios'
  if (type === 'income' && /\b(?:reembolso|estorno|devolucao de compra)\b/.test(text)) return 'Reembolsos'
  if (/\b(?:pix|ted|doc|transferencia|transfer)\b/.test(text)) return 'Transferências'
  if (/\bsaque\b/.test(text)) return 'Saques'
  if (/\bdeposito\b/.test(text)) return 'Depósitos'
  return null
}

/** Prefer known bank classifications; improve only missing or broad categories. */
export function categorizeStatement(category: unknown, description: string, type: Direction): string {
  let broad: string | null = null
  for (const source of sourceLabels(category).reverse()) {
    const translated = labels.get(key(source))
    if (!translated) continue
    const label = typeof translated === 'string' ? translated : translated[type]
    if (['Outros', 'A revisar', 'Recebimentos', 'Pagamentos', 'Transferências'].includes(label)) { broad ??= label; continue }
    return label
  }
  return fromDescription(description, type) ?? broad ?? 'A revisar'
}

export function bankAccountLabel(category: string): string {
  const accountTypes: Record<string, string> = {
    CHECKING_ACCOUNT: 'Conta corrente', SAVINGS_ACCOUNT: 'Poupança',
    CREDIT_CARD: 'Cartão de crédito', LOAN_ACCOUNT: 'Empréstimo',
    INVESTMENT_ACCOUNT: 'Investimento', PENSION_FUND_ACCOUNT: 'Previdência',
  }
  return accountTypes[category.toUpperCase()] ?? 'Conta bancária'
}
