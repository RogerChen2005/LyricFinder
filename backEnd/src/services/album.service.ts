import { album } from '../lib/netease'
import { normalizeSong, type UpstreamSong } from '../lib/songs'
import { ApiError } from '../session'
import { fetchArtwork } from '../lib/media'

export async function albumCover(id: number, cookie: string) {
  const { body } = await album({ id, cookie })
  const url = (body.album as { picUrl?: string } | undefined)?.picUrl
  if (!url) throw new ApiError(404, '该专辑没有封面')
  const data = await fetchArtwork(url)
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return { data, type: 'image/jpeg' }
  if (data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return { data, type: 'image/png' }
  throw new ApiError(502, '专辑封面格式不受支持')
}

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
