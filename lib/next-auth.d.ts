import type { DefaultSession } from 'next-auth'

declare module 'next-auth' {
  interface Session {
    user: NonNullable<DefaultSession['user']> & { id: string }
    sessionId: string
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    sid?: string
  }
}
