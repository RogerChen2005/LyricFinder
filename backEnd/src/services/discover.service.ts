import { homepage_block_page, recommend_songs, record_recent_song } from '@neteasecloudmusicapienhanced/api'
import { homepage_format } from '../lib/homepage_format'
import { normalizeSong, type UpstreamSong } from '../lib/songs'
import { checked } from '../lib/personal'
import { ApiError } from '../session'

export async function discover(cookie: string) {
  const { body } = await homepage_block_page({ cookie })
  if (!body.data) throw new ApiError(502, '暂时无法获取首页推荐')
  return homepage_format(body.data)
}

export async function personalSongs(source: 'daily' | 'recent', cookie: string) {
  const body = await checked(source === 'daily'
    ? recommend_songs({ cookie })
    : record_recent_song({ cookie, limit: 100 }))
  const data = body.data as { dailySongs?: UpstreamSong[]; list?: { data?: UpstreamSong }[] }
  const rows = source === 'daily' ? data?.dailySongs : data?.list?.map(entry => entry.data)
  if (!Array.isArray(rows)) throw new ApiError(502, '暂时无法读取个人歌曲')
  return { songs: rows.filter((row): row is UpstreamSong => !!row?.id && !!row?.name).map(normalizeSong) }
}
