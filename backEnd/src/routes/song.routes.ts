import type { FastifyInstance } from 'fastify'
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox'
import { audioCookie, userCookie } from '../session'
import { id, level, object } from '../schema'
import { getLyric, getSong, getSongUrl } from '../services/song.service'

export default async function songRoutes(server: FastifyInstance) {
  const app = server.withTypeProvider<TypeBoxTypeProvider>()
  const byId = { schema: { body: object({ id }) } }
  app.post('/api/song/detail', byId, req => getSong(req.body.id, userCookie(req)))
  app.post('/api/song/lyric', byId, req => getLyric(req.body.id, userCookie(req)))
  app.post('/api/song/url', { schema: { body: object({ id, level }) } },
    req => getSongUrl(req.body.id, audioCookie(req), req.body.level))
}
