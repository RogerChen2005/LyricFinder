import type { FastifyInstance } from 'fastify'
import { checkQr, fetchProfile, requestQr } from '../services/auth.service'
import { empty } from '../schema'
import { ApiError, currentUser, finishLogin, loginChallenge, logout, requireUser, storeChallenge } from '../session'
import type { SessionStatus } from '../types'

export default async function authRoutes(app: FastifyInstance) {
  const noParams = { schema: { body: empty } }

  app.get('/api/auth/session', async (request): Promise<SessionStatus> => ({
    profile: currentUser(request)?.profile ?? null,
    serverConfigured: Boolean(app.accounts.audioCookie),
  }))

  app.post('/api/auth/qr', noParams, async (request, reply) => {
    const { key, qrimg } = await requestQr()
    storeChallenge(request, reply, key)
    return { qrimg }
  })

  app.post('/api/auth/qr/check', noParams, async (request, reply) => {
    const pending = loginChallenge(request)
    if (!pending) return { code: 800 }
    if (pending.checking) throw new ApiError(429, '正在检查登录状态')
    pending.checking = true
    try {
      const { code, cookie } = await checkQr(pending.key)
      if (code === 800) pending.expires = 0
      if (code !== 803) return { code }
      if (!cookie) throw new ApiError(502, '登录凭证无效')
      const profile = await fetchProfile(cookie)
      if (loginChallenge(request) !== pending) return { code: 800 }
      finishLogin(request, reply, cookie, profile)
      return { code, profile }
    } finally {
      pending.checking = false
    }
  })

  app.post('/api/auth/user', noParams, async request => {
    const user = requireUser(request)
    const profile = await fetchProfile(user.cookie)
    if (user.userId !== profile.userid) throw new ApiError(401, '请重新登录')
    user.profile = profile
    return profile
  })
  app.post('/api/auth/logout', noParams, async (request, reply) => {
    logout(request, reply)
    return { ok: true }
  })
}
