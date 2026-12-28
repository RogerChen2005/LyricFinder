import type { FastifyInstance } from 'fastify'
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox'
import { getAlbum } from '../services/album.service'
import { catalogCookie } from '../session'
import { id, object } from '../schema'

export default async function albumRoutes(server: FastifyInstance) {
  const app = server.withTypeProvider<TypeBoxTypeProvider>()
  app.post('/api/album', { schema: { body: object({ id }) } }, req => getAlbum(req.body.id, catalogCookie(req)))
}
