import type { FastifyInstance } from 'fastify'
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox'
import { Type } from '@sinclair/typebox'
import { empty, id, object } from '../schema'
import { requireUser } from '../session'
import { listLikes, setLike } from '../services/likes.service'

export default async function likesRoutes(server: FastifyInstance) {
  const app = server.withTypeProvider<TypeBoxTypeProvider>()
  app.post('/api/likes', { schema: { body: empty } }, request =>
    listLikes(requireUser(request)))
  app.post('/api/likes/set', { schema: { body: object({ id, liked: Type.Boolean() }) } }, request =>
    setLike(requireUser(request), request.body.id, request.body.liked))
}
