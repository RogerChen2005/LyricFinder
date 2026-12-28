import type { FastifyInstance } from 'fastify'
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox'
import { artistInfo, artistAlbums } from '../services/artist.service'
import { id, object, offset } from '../schema'
import { catalogCookie } from '../session'

export default async function artistRoutes(server: FastifyInstance) {
  const app = server.withTypeProvider<TypeBoxTypeProvider>()
  app.post('/api/artist/info', { schema: { body: object({ id }) } },
    req => artistInfo(req.body.id, catalogCookie(req)))
  app.post('/api/artist/album', { schema: { body: object({ id, offset }) } },
    req => artistAlbums(req.body.id, catalogCookie(req), req.body.offset))
}
