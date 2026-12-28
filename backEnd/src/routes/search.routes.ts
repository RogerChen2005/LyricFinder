import type { FastifyInstance } from 'fastify'
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox'
import { Type } from '@sinclair/typebox'
import { find } from '../services/search.service'
import { object, offset } from '../schema'
import { catalogCookie } from '../session'

export default async function searchRoutes(server: FastifyInstance) {
  const app = server.withTypeProvider<TypeBoxTypeProvider>()
  const schema = { body: object({ key: Type.String({ minLength: 1, maxLength: 200, pattern: '\\S' }), offset }) }
  for (const category of ['all', 'song', 'list', 'album', 'artist'] as const) {
    const url = category === 'all' ? '/api/search' : '/api/search/' + category
    app.post(url, { schema }, req => find(category, req.body, catalogCookie(req)))
  }
}
