import type { FastifyInstance } from 'fastify'
import { currentUser, requireUser } from '../session'
import { empty } from '../schema'
import { discover, personalSongs } from '../services/discover.service'

export default async function discoverRoutes(app: FastifyInstance) {
  const schema = { body: empty }
  app.post('/api/discover', { schema }, req => discover(currentUser(req)?.cookie ?? ''))
  for (const source of ['daily', 'recent'] as const) {
    app.post('/api/discover/' + source, { schema }, req => personalSongs(source, requireUser(req).cookie))
  }
}
