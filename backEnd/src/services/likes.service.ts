import { like, likelist } from '@neteasecloudmusicapienhanced/api'
import { Type } from '@sinclair/typebox'
import { Value } from '@sinclair/typebox/value'
import { checked, upstreamError, type Account } from '../lib/personal'
import { id } from '../schema'

const songIds = Type.Array(id)

export async function listLikes(user: Account) {
  const { ids } = await checked(likelist({ uid: user.userId, cookie: user.cookie }))
  if (!Value.Check(songIds, ids)) throw upstreamError()
  return { ids }
}

export async function setLike(user: Account, songId: number, liked: boolean) {
  // SDK 4.33 treats a boolean false as a like. Only the string 'false' removes it.
  await checked(like({ id: songId, like: liked ? 'true' : 'false', cookie: user.cookie }))
  return { id: songId, liked }
}
