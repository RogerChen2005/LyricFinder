import { album } from '@neteasecloudmusicapienhanced/api'
import { normalizeSong, type UpstreamSong } from '../lib/songs'
import { ApiError } from '../session'

export async function getAlbum(id: number, cookie: string) {
  const { body } = await album({ id, cookie })
  const info = body.album as { name: string; picUrl: string; publishTime: number; size: number; description?: string }
  if (!info) throw new ApiError(404, '未找到该专辑')
  return {
    detail: {
      name: info.name,
      cover_img: info.picUrl,
      create_time: info.publishTime,
      count: info.size,
      description: info.description ?? '',
    },
    songs: ((body.songs ?? []) as UpstreamSong[]).map(normalizeSong),
  }
}
