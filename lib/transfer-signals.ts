type RawRecord = Record<string, unknown>
export interface PanoramaTransferSignals {
  sameOwner: boolean
  /** Transient persistence guard: new complete identity contradicts known ownership. */
  ownershipConflict: boolean
  transferLike: boolean
  counterpartyAccountId: string | null
  transferReference: string | null
}
type Routing = { bank: string; agency: string; number: string; digit: string }
const bankCodes: Record<string, string> = {
  // Verified COMPE codes, not a fuzzy match against the account's display name.
  // https://www.bcb.gov.br/content/estabilidadefinanceira/str1/ParticipantesSTR.pdf
  ofbancointer_br_retail: '077',
  ofnubank_br_retail: '260',
}
function object(value: unknown): RawRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as RawRecord : null
}
function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}
function id(value: unknown): string | null {
  const valueText = text(value)
  return valueText && valueText.length <= 191 ? valueText : null
}
function plain(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
}
function digits(value: unknown, maximum: number): string | null {
  const valueText = typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? String(value) : text(value)
  if (!valueText || !new RegExp(`^\\d{1,${maximum}}$`).test(valueText)) return null
  return valueText.replace(/^0+(?=\d)/, '')
}
function agency(value: unknown): string | null {
  const valueText = text(value)
  if (valueText?.includes('-')) {
    const match = /^(\d{1,6})-[\dXx]$/.exec(valueText)
    return match ? digits(match[1], 6) : null
  }
  return digits(value, 6)
}
function accountNumber(value: unknown, checkDigit: unknown): { number: string; digit: string } | null {
  const valueText = text(value)
  if (!valueText) return null
  const embedded = /^(\d{1,20})-([\dXx])$/.exec(valueText)
  const supplied = text(checkDigit)?.toUpperCase()
  const digit = embedded?.[2].toUpperCase() || supplied
  if (!digit || !/^[\dX]$/.test(digit) || (embedded && supplied && embedded[2].toUpperCase() !== supplied)) return null
  const number = digits(embedded ? embedded[1] : valueText, 20)
  return number && number !== '0' ? { number, digit } : null
}
function routeKey(route: Routing): string {
  return [route.bank, route.agency, route.number, route.digit].join(':')
}
function ownRouting(raw: RawRecord): Routing | null {
  const institution = object(raw.institution)
  const slug = text(institution?.name)?.toLowerCase() || ''
  const bank = bankCodes[slug], ownAgency = agency(raw.agency)
  const number = accountNumber(raw.number, raw.check_digit)
  if (!bank || !ownAgency || ownAgency === '0' || !number) return null
  const publicId = text(raw.public_identification_value)
  if (publicId) {
    const publicParts = /^(\d{1,6}(?:-[\dXx])?)\/(\d{1,20}(?:-[\dXx])?)$/.exec(publicId)
    if (!publicParts) return null
    const publicNumber = accountNumber(publicParts[2], number.digit)
    if (agency(publicParts[1]) !== ownAgency || !publicNumber || publicNumber.number !== number.number || publicNumber.digit !== number.digit) return null
  }
  return { bank, agency: ownAgency, ...number }
}
function counterpartyRouting(raw: RawRecord): Routing | null {
  const bankNumber = digits(raw.clearing_code, 3)
  const partyAgency = agency(raw.agency), number = accountNumber(raw.number, raw.check_digit)
  if (!bankNumber || bankNumber === '0' || !partyAgency || partyAgency === '0' || !number) return null
  return { bank: bankNumber.padStart(3, '0'), agency: partyAgency, ...number }
}

function document(value: unknown, declaredType?: unknown): string | null {
  const valueText = text(value)
  if (!valueText || !/^[\d.\-/\s]+$/.test(valueText)) return null
  const number = valueText.replace(/\D/g, '')
  const type = text(declaredType)?.toUpperCase()
  if (type && !['CPF', 'CNPJ'].includes(type)) return null
  if (/^(\d)\1+$/.test(number)) return null
  if (number.length === 11 && (!type || type === 'CPF')) {
    const digit = (size: number) => {
      const remainder = number.slice(0, size).split('').reduce((sum, value, index) => sum + Number(value) * (size + 1 - index), 0) % 11
      return remainder < 2 ? 0 : 11 - remainder
    }
    return digit(9) === Number(number[9]) && digit(10) === Number(number[10]) ? `CPF:${number}` : null
  }
  if (number.length === 14 && (!type || type === 'CNPJ')) {
    const digit = (size: number) => {
      const weights = size === 12 ? [5,4,3,2,9,8,7,6,5,4,3,2] : [6,5,4,3,2,9,8,7,6,5,4,3,2]
      const remainder = number.slice(0, size).split('').reduce((sum, value, index) => sum + Number(value) * weights[index], 0) % 11
      return remainder < 2 ? 0 : 11 - remainder
    }
    return digit(12) === Number(number[12]) && digit(13) === Number(number[13]) ? `CNPJ:${number}` : null
  }
  return null
}
function fullName(value: unknown): string | null {
  const valueText = text(value)
  if (!valueText || !/^[\p{L}\p{M}\s.'’\-]+$/u.test(valueText)) return null
  const name = plain(valueText).replace(/[.'’\-]/g, ' ').replace(/\s+/g, ' ').trim()
  const tokens = name.split(' ')
  return name.length >= 18 && tokens.length >= 3 && tokens.every(token => token.length >= 2 || token === 'e') ? name : null
}
function descriptionParty(raw: RawRecord): string | null {
  const description = text(raw.description)
  if (!description || (raw.type !== 'INFLOW' && raw.type !== 'OUTFLOW')) return null
  const direction = raw.type === 'INFLOW' ? '(?:recebido|recebida)' : '(?:enviado|enviada)'
  const normalized = plain(description)
  const transfer = new RegExp(`^transferencia ${direction} pelo pix\\s*\\|\\s*([^|]+)$`).exec(normalized)
  const pix = new RegExp(`^pix ${direction}\\s*[-–—]\\s*(.+)$`).exec(normalized)
  return fullName(transfer?.[1] || pix?.[1])
}
function transferLike(raw: RawRecord): boolean {
  const operation = text(raw.operation_type)?.toUpperCase() || ''
  if (/^(?:PIX|TED|DOC|TRANSFERENCIA_[A-Z0-9_]+)$/.test(operation)) return true
  const category = text(raw.category) || ''
  const description = text(raw.description) || ''
  return /\b(?:pix|ted|doc|transfer|transfers|transferencia|transferencias)\b/.test(plain(`${category} ${description}`))
}

/**
 * The arguments are records from the authenticated user's Belvo connection only.
 * No document or holder name escapes this function. `hash` must be a keyed hash.
 * Owner schema: https://developers.belvo.com/apis/belvoopenapispec/owners
 */
export function buildPanoramaTransferSignals(
  rawTransactions: readonly RawRecord[], rawAccounts: readonly RawRecord[], rawOwners: readonly RawRecord[], hash: (value: string) => string,
): Map<string, PanoramaTransferSignals> {
  const cashAccounts = new Map<string, RawRecord>()
  const routes = new Map<string, Set<string>>()
  for (const account of rawAccounts) {
    const accountId = id(account.id) || id(account.account_id)
    if (!accountId || account.currency !== 'BRL' || !['CHECKING_ACCOUNT', 'SAVINGS_ACCOUNT'].includes(String(account.category))) continue
    cashAccounts.set(accountId, account)
    const route = ownRouting(account)
    if (route) {
      const key = routeKey(route), matches = routes.get(key) || new Set<string>()
      matches.add(accountId); routes.set(key, matches)
    }
  }
  const documents = new Set<string>(), names = new Set<string>()
  for (const owner of rawOwners) {
    const identity = object(owner.document_id)
    const ownerDocument = identity ? document(identity.document_number, identity.document_type) : null
    if (ownerDocument) documents.add(hash(`document:${ownerDocument}`))
    const legacyName = [text(owner.first_name), text(owner.last_name), text(owner.second_last_name)].filter(Boolean).join(' ')
    const primaryNames=[owner.display_name, owner.company_name, legacyName]
    const ownerNames=primaryNames.some(value=>Boolean(fullName(value)))?primaryNames:[owner.name,owner.full_name]
    for (const value of ownerNames) {
      const name = fullName(value)
      if (name) names.add(hash(`name:${name}`))
    }
  }
  const prepared = rawTransactions.map(raw => {
    const transactionId = id(raw.id) || id(raw.transaction_id)
    const accountId = id(raw.account_id) || id(object(raw.account)?.id)
    const party = object(raw.counterparty)
    const like = transferLike(raw)
    const partyRoute = party ? counterpartyRouting(party) : null
    const possibleAccounts = partyRoute ? routes.get(routeKey(partyRoute)) : null
    const destination = possibleAccounts?.size === 1 ? Array.from(possibleAccounts)[0] : null
    const otherOwnedAccount = Boolean(accountId && cashAccounts.has(accountId) && destination && destination !== accountId && like)
    const partyDocument = party ? document(party.document_number) : null
    // Routing establishes ownership of a full document, independently of coincident amounts.
    // A name match never seeds document ownership, and masked suffixes are never accepted.
    if (otherOwnedAccount && partyDocument) documents.add(hash(`document:${partyDocument}`))
    return { raw, transactionId, accountId, party, like, destination: otherOwnedAccount ? destination : null, partyDocument }
  })
  const result = new Map<string, PanoramaTransferSignals>()
  for (const { raw, transactionId, accountId, party, like, destination, partyDocument } of prepared) {
    if (!transactionId) continue
    const knownAccount = Boolean(accountId && cashAccounts.has(accountId))
    const suppliedName = text(party?.name)
    const name = suppliedName ? fullName(suppliedName) : descriptionParty(raw)
    const matchingDocument = partyDocument ? documents.has(hash(`document:${partyDocument}`)) : false
    const ownershipConflict = Boolean(partyDocument && documents.size > 0 && !matchingDocument)
    // A complete contradictory document is stronger evidence than an equal name.
    const nameCanIdentify = !partyDocument || documents.size === 0 || matchingDocument
    const matchingName = nameCanIdentify && name ? names.has(hash(`name:${name}`)) : false
    const reference = text(raw.end_to_end_id) || text(raw.pix_end_to_end_id)
    result.set(transactionId, {
      sameOwner: Boolean(knownAccount && like && (destination || matchingDocument || matchingName)),
      ownershipConflict,
      transferLike: like,
      counterpartyAccountId: destination,
      transferReference: like && reference && reference.length <= 200 ? hash(`reference:${reference}`) : null,
    })
  }
  return result
}
