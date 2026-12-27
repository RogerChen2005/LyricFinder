import {
  playlist_create, playlist_delete, playlist_detail, playlist_name_update, playlist_subscribe,
  playlist_track_all, playlist_tracks, user_playlist,
} from '@neteasecloudmusicapienhanced/api'
import { Type, type Static } from '@sinclair/typebox'
import { Value } from '@sinclair/typebox/value'
import { normalizeSong } from '../lib/songs'
import type { LibraryItem, PlaylistAccess, PlaylistDetail } from '../types'
import { id } from '../schema'
import { ApiError } from '../session'
import { checked, upstreamError, type Account } from '../lib/personal'

const optionalText = Type.Optional(Type.Union([Type.String(), Type.Null()]))
const Playlist = Type.Object({
  id, name: Type.String(),
  userId: Type.Optional(id),
  creator: Type.Optional(Type.Union([Type.Object({ userId: id, nickname: optionalText }), Type.Null()])),
  trackCount: Type.Integer({ minimum: 0 }),
  specialType: Type.Optional(Type.Integer()),
  subscribed: Type.Optional(Type.Union([Type.Boolean(), Type.Null()])),
  coverImgUrl: optionalText,
  description: optionalText,
  createTime: Type.Optional(Type.Number()),
})
const Songs = Type.Array(Type.Object({
  id, name: Type.String(),
  ar: Type.Array(Type.Object({ id: Type.Number(), name: Type.String() })),
  al: Type.Object({ id: Type.Number(), name: Type.String(), picUrl: Type.Optional(Type.String()) }),
}))

function access(item: Static<typeof Playlist>, user?: Account): PlaylistAccess {
  const owner = item.userId ?? item.creator?.userId
  if (!owner || (item.creator && item.creator.userId !== owner)) throw upstreamError()
  const owned = owner === user?.userId
  return {
    id: item.id,
    count: item.trackCount,
    owned,
    special: !!item.specialType,
    subscribed: !!user && !owned && !!item.subscribed,
  }
}

export async function listMine(user: Account) {
  const list: LibraryItem[] = []
  const seen = new Set<number>()
  const limit = 100
  // Stop on inconsistent pagination instead of looping on an upstream failure.
  for (let offset = 0; offset < 10000; offset += limit) {
    const { playlist, more } = await checked(user_playlist({
      uid: user.userId, cookie: user.cookie, limit, offset,
    }))
    if (!Value.Check(Type.Array(Playlist), playlist)) throw upstreamError()
    const before = list.length
    for (const item of playlist) {
      if (seen.has(item.id)) continue
      seen.add(item.id)
      list.push({
        ...access(item, user),
        list_name: item.name,
        img_url: item.coverImgUrl ?? '',
      })
    }
    if (more === false || more === undefined) return { list }
    if (more !== true || list.length === before) break
  }
  throw upstreamError()
}

export async function detail(user: Account | undefined, id: number): Promise<PlaylistDetail> {
  const { playlist } = await checked(playlist_detail({ id, cookie: user?.cookie ?? '' }))
  if (!Value.Check(Playlist, playlist) || playlist.id !== id) throw upstreamError()
  return {
    ...access(playlist, user),
    name: playlist.name,
    creator: playlist.creator?.nickname ?? '',
    cover_img: playlist.coverImgUrl ?? '',
    create_time: playlist.createTime,
    description: playlist.description ?? '',
  }
}

export async function songs(cookie: string, query: { id: number; offset?: number }) {
  const { songs } = await checked(playlist_track_all({ id: query.id, offset: query.offset ?? 0, limit: 30, cookie }))
  if (!Value.Check(Songs, songs)) throw upstreamError()
  return { songs: songs.map(normalizeSong) }
}

async function requireEditable(user: Account, id: number) {
  const playlist = await detail(user, id)
  if (!playlist.owned) throw new ApiError(403, '只能修改自己创建的歌单')
  if (playlist.special) throw new ApiError(403, '内置歌单不支持修改')
}

export async function create(user: Account, name: string, privacy: 0 | 10 = 10) {
  const body = await checked(playlist_create({ name, privacy, cookie: user.cookie }))
  const createdId = (body.playlist as { id?: number } | undefined)?.id ?? body.id
  if (!Value.Check(id, createdId)) throw upstreamError()
  return { id: createdId }
}

export async function rename(user: Account, id: number, name: string) {
  await requireEditable(user, id)
  await checked(playlist_name_update({ id, name, cookie: user.cookie }))
  return { ok: true }
}

export async function remove(user: Account, id: number) {
  await requireEditable(user, id)
  await checked(playlist_delete({ id, cookie: user.cookie }))
  return { ok: true }
}

export async function changeTrack(user: Account, { id, songId, op }: { id: number; songId: number; op: 'add' | 'remove' }) {
  await requireEditable(user, id)
  await checked(playlist_tracks({
    pid: id, op: op === 'remove' ? 'del' : 'add', tracks: String(songId), cookie: user.cookie,
  }))
  return { ok: true }
}

export async function subscribe(user: Account, id: number, subscribed: boolean) {
  const playlist = await detail(user, id)
  if (playlist.owned) throw new ApiError(403, '不能收藏自己的歌单')
  await checked(playlist_subscribe({ id, t: subscribed ? 1 : 0, cookie: user.cookie }))
  return { ok: true }
}
