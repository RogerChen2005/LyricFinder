import { randomUUID } from 'node:crypto'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { UserInfo } from './types'

export class ApiError extends Error {
  constructor(public statusCode: number, message: string) { super(message) }
}

interface Session {
  userId: number
  cookie: string
  profile: UserInfo
  expires: number
}
interface Challenge {
  key: string
  expires: number
  checking: boolean
}

declare module 'fastify' {
  interface FastifyInstance {
    accounts: {
      audioCookie: string
      secure: boolean
      sessions: Map<string, Session>
      pending: Map<string, Challenge>
    }
  }
}

const SESSION = 'lf_session'
const LOGIN = 'lf_login'
const lifetime = 24 * 3600
const qrLifetime = 180

export function setupSessions(app: FastifyInstance, audioCookie: string, secure: boolean) {
  const sessions = new Map<string, Session>()
  const pending = new Map<string, Challenge>()
  app.decorate('accounts', { audioCookie, secure, sessions, pending })
  const timer = setInterval(() => {
    for (const [id, s] of sessions) if (s.expires <= Date.now()) sessions.delete(id)
    for (const [id, c] of pending) if (c.expires <= Date.now()) pending.delete(id)
  }, 60_000)
  timer.unref()
  app.addHook('onClose', async () => {
    clearInterval(timer)
    sessions.clear()
    pending.clear()
  })
}

function cookieOptions(request: FastifyRequest) {
  return { path: '/api', sameSite: 'strict' as const, httpOnly: true, secure: request.server.accounts.secure }
}

export function currentUser(request: FastifyRequest) {
  const sessions = request.server.accounts.sessions
  const id = request.cookies[SESSION]
  if (!id) return
  const user = sessions.get(id)
  if (user && user.expires > Date.now()) return user
  sessions.delete(id)
}

export function requireUser(request: FastifyRequest) {
  const user = currentUser(request)
  if (!user) throw new ApiError(401, '请先登录个人账号')
  return user
}

export function userCookie(request: FastifyRequest): string {
  return currentUser(request)?.cookie ?? ''
}

// Only for resolving a playback or download URL. Tags and artwork use the listener.
export function audioCookie(request: FastifyRequest): string {
  return request.server.accounts.audioCookie || userCookie(request)
}

export function storeChallenge(request: FastifyRequest, reply: FastifyReply, key: string) {
  const { pending } = request.server.accounts
  pending.delete(request.cookies[LOGIN] ?? '')
  if (pending.size >= 500) throw new ApiError(429, '登录请求过多，请稍后重试')
  const id = randomUUID()
  pending.set(id, { key, expires: Date.now() + qrLifetime * 1000, checking: false })
  reply.setCookie(LOGIN, id, { ...cookieOptions(request), maxAge: qrLifetime })
}

export function loginChallenge(request: FastifyRequest) {
  const pending = request.server.accounts.pending
  const id = request.cookies[LOGIN] ?? ''
  const entry = pending.get(id)
  if (entry && entry.expires > Date.now()) return entry
  pending.delete(id)
}

export function finishLogin(request: FastifyRequest, reply: FastifyReply, cookie: string, profile: UserInfo) {
  const sessions = request.server.accounts.sessions
  if (sessions.size >= 5000) throw new ApiError(503, '会话已满，请稍后再试')
  sessions.delete(request.cookies[SESSION] ?? '')
  request.server.accounts.pending.delete(request.cookies[LOGIN] ?? '')
  reply.clearCookie(LOGIN, cookieOptions(request))
  const id = randomUUID()
  sessions.set(id, { userId: profile.userid, cookie, profile, expires: Date.now() + lifetime * 1000 })
  reply.setCookie(SESSION, id, { ...cookieOptions(request), maxAge: lifetime })
}

export function logout(request: FastifyRequest, reply: FastifyReply) {
  const accounts = request.server.accounts
  accounts.sessions.delete(request.cookies[SESSION] ?? '')
  accounts.pending.delete(request.cookies[LOGIN] ?? '')
  reply.clearCookie(LOGIN, cookieOptions(request))
  reply.clearCookie(SESSION, cookieOptions(request))
}
