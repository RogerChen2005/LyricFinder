import type { FastifyInstance } from 'fastify'
import { Type, type TypeBoxTypeProvider, type TProperties } from '@fastify/type-provider-typebox'
import { currentUser, requireUser } from '../session'
import * as playlists from '../services/playlist.service'
import { object, id, offset } from '../schema'

const name = Type.String({ minLength: 1, maxLength: 40, pattern: '\\S' })
const privacy = Type.Optional(Type.Union([Type.Literal(0), Type.Literal(10)]))
const op = Type.Union([Type.Literal('add'), Type.Literal('remove')])

function body<T extends TProperties>(properties: T) {
  return { schema: { body: object(properties) } }
}

export default async function playlistRoutes(server: FastifyInstance): Promise<void> {
  const app = server.withTypeProvider<TypeBoxTypeProvider>()

  app.post('/api/playlist', body({}), request =>
    playlists.listMine(requireUser(request)))

  app.post('/api/playlist/detail', body({ id }), request =>
    playlists.detail(currentUser(request), request.body.id))

  app.post('/api/playlist/song', body({ id, offset }), request =>
    playlists.songs(currentUser(request)?.cookie ?? '', request.body))

  app.post('/api/playlist/create', body({ name, privacy }), request =>
    playlists.create(requireUser(request), request.body.name.trim(), request.body.privacy))

  app.post('/api/playlist/rename', body({ id, name }), request =>
    playlists.rename(requireUser(request), request.body.id, request.body.name.trim()))

  app.post('/api/playlist/delete', body({ id }), request =>
    playlists.remove(requireUser(request), request.body.id))

  app.post('/api/playlist/track', body({ id, songId: id, op }), request =>
    playlists.changeTrack(requireUser(request), request.body))

  app.post('/api/playlist/subscribe', body({ id, subscribed: Type.Boolean() }), request =>
    playlists.subscribe(requireUser(request), request.body.id, request.body.subscribed))
}
