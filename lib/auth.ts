import CredentialsProvider from 'next-auth/providers/credentials'
import bcrypt from 'bcryptjs'
import { getDB, initDB } from './db'
import { isRateLimited, rateLimitClient } from './rate-limit'
import { decode } from 'next-auth/jwt'
import type { NextAuthOptions } from 'next-auth'

const SESSION_AGE = 8 * 60 * 60

export const authOptions: NextAuthOptions = {
  providers: [
    CredentialsProvider({
      name: 'credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Senha', type: 'password' },
      },
      async authorize(credentials, req) {
        if (typeof credentials?.email !== 'string' || typeof credentials?.password !== 'string' ||
            !credentials.email || !credentials.password || credentials.email.length > 200) return null

        const ip = rateLimitClient(req.headers?.['x-financedash-client-ip'])
        let limited: boolean
        try {
          limited = await isRateLimited('login:ip:' + ip, 10, 900_000) ||
            await isRateLimited('login:email:' + credentials.email.toLowerCase(), 10, 900_000)
        } catch {
          throw new Error('Login temporariamente indisponível. Tente novamente mais tarde.')
        }
        if (limited) throw new Error('Muitas tentativas. Aguarde 15 minutos.')

        if (bcrypt.truncates(credentials.password)) return null
        await initDB()
        const sql = getDB()
        const rows = await sql`
          SELECT id, email, password_hash FROM users WHERE email = ${credentials.email} LIMIT 1
        `
        if (rows.length === 0) return null

        const user = rows[0] as { id: string; email: string; password_hash: string }
        const valid = await bcrypt.compare(credentials.password, user.password_hash)
        if (!valid) return null

        return { id: user.id, email: user.email }
      },
    }),
  ],
  session: {
    strategy: 'jwt',
    maxAge: SESSION_AGE, // 8 hours
  },
  jwt: {
    maxAge: SESSION_AGE,
    async decode(params) {
      const token = await decode(params)
      if (!token?.sub || !token.sid) return null
      const active = await getDB()`
        SELECT expires_at FROM auth_sessions
        WHERE id = ${token.sid} AND user_id = ${token.sub} AND expires_at > NOW()
      `
      if (!active.length) return null
      token.sessionExpiresAt = new Date(active[0].expires_at).toISOString()
      return token
    },
  },
  pages: { signIn: '/login' },
  secret: process.env.NEXTAUTH_SECRET,
  events: {
    async signOut(message) {
      if ('token' in message && message.token?.sub && message.token.sid) {
        await getDB()`DELETE FROM auth_sessions WHERE id = ${message.token.sid} AND user_id = ${message.token.sub}`
      }
    },
  },
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.sid = crypto.randomUUID()
        await getDB()`
          INSERT INTO auth_sessions (id, user_id, expires_at)
          VALUES (${token.sid}, ${user.id}, NOW() + ${SESSION_AGE}::integer * INTERVAL '1 second')
        `
      }
      return token
    },
    async session({ session, token }) {
      session.user.id = token.sub!
      session.sessionId = token.sid!
      if (typeof token.sessionExpiresAt === 'string') session.expires = token.sessionExpiresAt
      return session
    },
  },
}
