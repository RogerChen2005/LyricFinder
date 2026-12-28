import type { FastifyInstance } from 'fastify'
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox'
import { albumCover, getAlbum } from '../services/album.service'
import { userCookie } from '../session'
import { id, object } from '../schema'

export default async function albumRoutes(server: FastifyInstance) {
  const app = server.withTypeProvider<TypeBoxTypeProvider>()
  const byId = { schema: { body: object({ id }) } }
  app.post('/api/album', byId, req => getAlbum(req.body.id, userCookie(req)))
  app.post('/api/album/cover', byId, async (req, reply) => {
    const { data, type } = await albumCover(req.body.id, userCookie(req))
    return reply.header('X-Content-Type-Options', 'nosniff').type(type).send(data)
  })
}
