import type { FastifyInstance } from 'fastify'
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox'
import { Type } from '@sinclair/typebox'
import { Downloads } from '../services/download.service'
import { catalogCookie, currentUser } from '../session'
import { object, id, level } from '../schema'

export default async function downloadRoutes(server: FastifyInstance) {
  const app = server.withTypeProvider<TypeBoxTypeProvider>()
  const downloads = new Downloads()
  app.addHook('onClose', async () => downloads.close())
  const body = object({
    query: object({ id }),
    options: object({ level, mode: Type.Integer({ minimum: 0, maximum: 1 }) }),
  })
  app.post('/api/download/music', { schema: { body } }, req =>
    downloads.prepare(req.body.query.id, req.body.options, catalogCookie(req), currentUser(req)?.userId))

  app.post('/api/file', { schema: { body: object({ fileId: Type.String({ format: 'uuid' }) }) } },
    async (req, reply) => {
      const file = downloads.take(req.body.fileId, currentUser(req)?.userId)
      return reply.type('application/octet-stream')
        .header('Content-Length', file.size)
        .header('Content-Disposition', "attachment; filename*=UTF-8''" + encodeURIComponent(file.filename))
        .send(file.stream)
    })
}
