import 'server-only'
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { auth, type OAuthClientProvider, type OAuthDiscoveryState } from '@modelcontextprotocol/sdk/client/auth.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js'
import { getDB, initDB } from './db'

export const PANORAMA_URL = 'https://panorama-mcp.belvo.com/mcp'
const ISSUER = 'https://auth.panorama.belvo.com'
const METADATA = new URL('https://panorama-mcp.belvo.com/.well-known/oauth-protected-resource/mcp')
type State = { client?: OAuthClientInformationMixed; tokens?: OAuthTokens; discovery?: OAuthDiscoveryState; verifier?: string; nonce?: string; started?: number }
function encryptionKey() {
  if (!process.env.NEXTAUTH_SECRET) throw new Error('Segredo da aplicação não configurado')
  return createHash('sha256').update(process.env.NEXTAUTH_SECRET).digest()
}
export function encryptPanorama(state: State, userId: string) {
  const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', encryptionKey(), nonce)
  cipher.setAAD(Buffer.from(userId))
  const data = Buffer.concat([cipher.update(JSON.stringify(state), 'utf8'), cipher.final()])
  return [nonce, cipher.getAuthTag(), data].map(value => value.toString('base64url')).join('.')
}
export function decryptPanorama(value: string, userId: string): State {
  const [nonce, tag, body] = value.split('.').map(part => Buffer.from(part, 'base64url'))
  if (!nonce || !tag || !body) throw new Error('Conexão inválida')
  const cipher = createDecipheriv('aes-256-gcm', encryptionKey(), nonce)
  cipher.setAAD(Buffer.from(userId)); cipher.setAuthTag(tag)
  return JSON.parse(Buffer.concat([cipher.update(body), cipher.final()]).toString('utf8'))
}
export function validPanoramaState(saved: string | undefined, returned: string | null, cookie: string | undefined, started: number | undefined) {
  if (!saved || !returned || !cookie || !started || Date.now() - started > 10 * 60 * 1000) return false
  const expected = Buffer.from(saved), received = Buffer.from(returned), bound = Buffer.from(cookie)
  return expected.length === received.length && expected.length === bound.length && timingSafeEqual(expected, received) && timingSafeEqual(expected, bound)
}
let initialization: Promise<void> | undefined
export function initPanorama() {
  if (!initialization) initialization = (async () => {
    await initDB()
    await getDB()`CREATE TABLE IF NOT EXISTS panorama_connections (
      user_id VARCHAR(191) PRIMARY KEY, encrypted_state MEDIUMTEXT NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  })().catch(error => { initialization = undefined; throw error })
  return initialization
}
export async function panoramaFetch(input: string | URL | Request, init?: RequestInit) {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
  if (![ISSUER, 'https://panorama-mcp.belvo.com'].includes(url.origin)) throw new Error('Origem OAuth não permitida')
  return fetch(input, { ...init, redirect: 'error', cache: 'no-store', signal: init?.signal ?? AbortSignal.timeout(30000) })
}
export class PanoramaProvider implements OAuthClientProvider {
  authorizationUrl?: URL
  constructor(readonly userId: string, public saved: State) {}
  get redirectUrl() {
    const origin = new URL(process.env.NEXTAUTH_URL || 'http://localhost:3000')
    if (process.env.NODE_ENV === 'production' && origin.protocol !== 'https:') throw new Error('OAuth requer HTTPS')
    return new URL('/api/panorama/callback', origin).href
  }
  get clientMetadata(): OAuthClientMetadata {
    return { client_name: 'FinanceDash', redirect_uris: [this.redirectUrl], token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], scope: 'openid profile email offline_access' }
  }
  get clientMetadataUrl() { return new URL('/oauth/panorama-client.json', this.redirectUrl).href }
  state() { return this.saved.nonce || '' }
  clientInformation() { return this.saved.client }
  tokens() { return this.saved.tokens }
  discoveryState() { return this.saved.discovery }
  async persist() {
    const encrypted = encryptPanorama(this.saved, this.userId)
    await getDB()`INSERT INTO panorama_connections(user_id,encrypted_state) VALUES (${this.userId},${encrypted})
      ON DUPLICATE KEY UPDATE encrypted_state=VALUES(encrypted_state),updated_at=CURRENT_TIMESTAMP`
  }
  async saveClientInformation(client: OAuthClientInformationMixed) { this.saved.client = client; await this.persist() }
  async saveTokens(tokens: OAuthTokens) { this.saved.tokens = tokens; await this.persist() }
  async saveCodeVerifier(verifier: string) { this.saved.verifier = verifier; await this.persist() }
  async saveDiscoveryState(discovery: OAuthDiscoveryState) {
    if (discovery.authorizationServerUrl.replace(/\/$/, '') !== ISSUER) throw new Error('Emissor OAuth não permitido')
    this.saved.discovery = discovery; await this.persist()
  }
  codeVerifier() { if (!this.saved.verifier) throw new Error('Autorização expirada'); return this.saved.verifier }
  redirectToAuthorization(url: URL) { if (url.origin !== ISSUER) throw new Error('Emissor OAuth inválido'); this.authorizationUrl = url }
  async invalidateCredentials(scope: 'all' | 'client' | 'tokens' | 'verifier' | 'discovery') {
    if (scope === 'all') this.saved = {}
    else if (scope === 'client') delete this.saved.client
    else if (scope === 'tokens') delete this.saved.tokens
    else if (scope === 'verifier') delete this.saved.verifier
    else delete this.saved.discovery
    await this.persist()
  }
}
export async function panoramaProvider(userId: string) {
  await initPanorama()
  const rows = await getDB()`SELECT encrypted_state FROM panorama_connections WHERE user_id=${userId}`
  return new PanoramaProvider(userId, rows.length ? decryptPanorama(rows[0].encrypted_state, userId) : {})
}
export async function beginPanorama(userId: string) {
  const provider = await panoramaProvider(userId)
  // Starting again explicitly requests a new grant without discarding the registered client.
  provider.saved = { client: provider.saved.client, nonce: randomBytes(32).toString('base64url'), started: Date.now() }
  await provider.persist()
  await auth(provider, { serverUrl: PANORAMA_URL, resourceMetadataUrl: METADATA, fetchFn: panoramaFetch })
  if (!provider.authorizationUrl) throw new Error('Não foi possível iniciar a autorização')
  return { url: provider.authorizationUrl, state: provider.saved.nonce! }
}
export async function completePanorama(provider: PanoramaProvider, code: string) {
  await auth(provider, { serverUrl: PANORAMA_URL, authorizationCode: code, resourceMetadataUrl: METADATA, fetchFn: panoramaFetch })
  delete provider.saved.nonce; delete provider.saved.verifier; delete provider.saved.started
  await provider.persist()
}
export async function panoramaTools(userId: string) {
  const provider = await panoramaProvider(userId)
  if (!provider.saved.tokens) throw new Error('Autorize a Belvo primeiro')
  const client = new Client({ name: 'FinanceDash', version: '0.1.0' })
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(PANORAMA_URL), { authProvider: provider, fetch: panoramaFetch }))
    const result = await client.listTools()
    return result.tools
  } finally { await client.close() }
}

const PANORAMA_READ_TOOLS = {
  connections: 'list_connections',
  accounts: 'open_finance_list_accounts',
  owners: 'open_finance_list_owners',
  transactions: 'open_finance_list_transactions',
  bills: 'open_finance_list_bills',
} as const
export type PanoramaResource = keyof typeof PANORAMA_READ_TOOLS

export class PanoramaSourceError extends Error {
  readonly name = 'PanoramaSourceError'
  constructor(readonly code: 'rate_limit' | 'source_error') {
    super(code === 'rate_limit' ? 'A Belvo limitou temporariamente as consultas. Aguarde alguns minutos.' : 'A Belvo não conseguiu consultar este recurso.')
    Object.setPrototypeOf(this, new.target.prototype)
  }
}
function isRateLimitError(value: unknown): boolean {
  if (typeof value === 'string') return /rate[\s_-]*limit|too[\s_-]*many|\b429\b|throttl/i.test(value)
  if (!value || typeof value !== 'object') return false
  const error = value as Record<string, unknown>
  return error.code === 429 || error.status === 429 || error.statusCode === 429 || isRateLimitError(error.message)
}
function toolText(content: unknown) {
  return Array.isArray(content) ? content.filter((item): item is { type: 'text'; text: string } =>
    item !== null && typeof item === 'object' && item.type === 'text' && typeof item.text === 'string'
  ).map(item => item.text).join('\n').trim() : ''
}

export function parsePanoramaToolResult(result: unknown): unknown {
  if (!result || typeof result !== 'object') throw new PanoramaSourceError('source_error')
  const payload = result as Record<string, unknown>
  if (payload.isError === true) throw new PanoramaSourceError(isRateLimitError(toolText(payload.content)) ? 'rate_limit' : 'source_error')
  if (payload.structuredContent !== undefined) return payload.structuredContent
  const text = toolText(payload.content)
  if (!text) throw new PanoramaSourceError('source_error')
  try { return JSON.parse(text) as unknown }
  catch { throw new PanoramaSourceError('source_error') }
}

export type PanoramaRead = (resource: PanoramaResource, args?: Record<string, unknown>) => Promise<unknown>
export async function withPanoramaReader<T>(userId: string, work: (read: PanoramaRead) => Promise<T>): Promise<T> {
  const provider = await panoramaProvider(userId)
  if (!provider.saved.tokens) throw new Error('Autorize a Belvo primeiro.')
  const client = new Client({ name: 'FinanceDash', version: '0.1.0' })
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(PANORAMA_URL), { authProvider: provider, fetch: panoramaFetch }))
    const discovered = new Map<string, boolean>()
    const allowedNames = new Set<string>(Object.values(PANORAMA_READ_TOOLS))
    let cursor: string | undefined
    const seen = new Set<string>()
    for (let page = 0; page < 25; page++) {
      const tools = await client.listTools(cursor ? { cursor } : undefined)
      for (const tool of tools.tools) {
        if (!allowedNames.has(tool.name)) continue
        const readOnly = tool.annotations?.readOnlyHint === true && tool.annotations?.destructiveHint !== true
        // Conflicting duplicate metadata must never relax a prior read-only restriction.
        discovered.set(tool.name, readOnly && discovered.get(tool.name) !== false)
      }
      if (discovered.size === allowedNames.size || !tools.nextCursor || seen.has(tools.nextCursor)) break
      cursor = tools.nextCursor
      seen.add(cursor)
    }
    return await work(async (resource, args = {}) => {
      if (!Object.prototype.hasOwnProperty.call(PANORAMA_READ_TOOLS, resource)) throw new Error('Recurso Belvo não permitido.')
      const toolName = PANORAMA_READ_TOOLS[resource]
      if (!discovered.has(toolName)) throw new Error('O recurso solicitado não está disponível nesta conexão Belvo.')
      if (!discovered.get(toolName)) throw new Error('O recurso Belvo não está marcado como somente leitura.')
      const result = await client.callTool({ name: toolName, arguments: args }, undefined, { timeout: 30000 })
      return parsePanoramaToolResult(result)
    })
  } catch (error) {
    if (error instanceof PanoramaSourceError) throw error
    if (isRateLimitError(error)) throw new PanoramaSourceError('rate_limit')
    throw error
  } finally { await client.close() }
}

export async function readPanoramaResource(userId: string, resource: PanoramaResource, args: Record<string, unknown> = {}): Promise<unknown> {
  if (!Object.prototype.hasOwnProperty.call(PANORAMA_READ_TOOLS, resource)) throw new Error('Recurso Belvo não permitido.')
  return withPanoramaReader(userId, read => read(resource, args))
}
