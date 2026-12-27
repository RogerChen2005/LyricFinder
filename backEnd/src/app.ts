import Fastify from 'fastify'
import cookie from '@fastify/cookie'
import fastifyStatic from '@fastify/static'
import path from 'node:path'
import fs from 'node:fs'
import { ApiError, setupSessions, logout } from './session'
import searchRoutes from './routes/search.routes'
import songRoutes from './routes/song.routes'
import playlistRoutes from './routes/playlist.routes'
import likesRoutes from './routes/likes.routes'
import albumRoutes from './routes/album.routes'
import artistRoutes from './routes/artist.routes'
import discoverRoutes from './routes/discover.routes'
import authRoutes from './routes/auth.routes'
import downloadRoutes from './routes/download.routes'

interface AppOptions {
  serverCookie?: string
  secure?: boolean
  logger?: boolean
  staticDir?: string
}

export async function buildApp(options: AppOptions = {}) {
  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: 64 * 1024,
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false } },
  })
  await app.register(cookie)
  setupSessions(app, options.serverCookie ?? '', options.secure ?? false)
  app.setErrorHandler((error, req, reply) => {
    // SDK failures can contain upstream credentials or entire HTTP requests.
    const err = error as { statusCode?: number; validation?: unknown; status?: number }
    const code = err.statusCode ?? (err.status === 401 ? 502 : err.status)
    if (code === 401 && error instanceof ApiError && req.cookies.lf_session) {
      logout(req, reply)
    }
    const status = code && [400, 401, 403, 404, 409, 413, 415, 422, 429, 503].includes(code) ? code : 502
    if (status >= 500) req.log.warn({ route: req.routeOptions.url, status }, 'Request failed')
    const message = error instanceof ApiError ? error.message :
      err.validation || status === 400 ? '请求参数无效' :
      status === 401 ? '请重新登录个人账号' :
      status === 403 ? '无权执行此操作' :
      status === 404 ? '未找到该资源' :
      status === 429 ? '操作频繁，请稍后重试' : '请求失败，请稍后再试'
    return reply.code(status).send({ message })
  })
  app.addHook('onRequest', async (req, reply) => {
    if (!req.url.startsWith('/api/')) return
    reply.header('Cache-Control', 'no-store')
    if (req.method === 'POST') {
      if (req.headers['sec-fetch-site'] === 'cross-site') throw new ApiError(403, '不允许跨站请求')
      if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
        throw new ApiError(415, '请使用 JSON 请求')
      }
    }
  })
  app.get('/api/health', async () => ({ ok: true }))
  for (const routes of [searchRoutes, songRoutes, playlistRoutes, likesRoutes, albumRoutes, artistRoutes, discoverRoutes, authRoutes, downloadRoutes]) {
    await app.register(routes)
  }
  const staticDir = options.staticDir ?? path.join(__dirname, '..', 'static')
  if (fs.existsSync(staticDir)) await app.register(fastifyStatic, { root: staticDir })
  return app
}
