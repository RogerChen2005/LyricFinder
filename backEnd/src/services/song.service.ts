import { song_detail, song_url_v1, lyric, type SoundQualityType } from '../lib/netease'
import { normalizeSong, type UpstreamSong } from '../lib/songs'
import { ApiError } from '../session'

export async function getSong(id: number, cookie: string) {
  const { body } = await song_detail({ ids: String(id), cookie })
  const song = (body.songs as UpstreamSong[] | undefined)?.[0]
  if (!song) throw new ApiError(404, '未找到歌曲')
  return normalizeSong(song)
}

export async function getSongUrl(id: number, cookie: string, level = 'exhigh') {
  const { body } = await song_url_v1({ id, level: level as SoundQualityType, cookie })
  const item = (body.data as { url?: string; type: string; time?: number; freeTrialInfo?: unknown }[] | undefined)?.[0]
  if (!item?.url) throw new ApiError(403, '当前账号无法播放该歌曲')
  // Only report the duration supplied with the playback grant. Catalog duration
  // can describe the full track even when this account gets a preview.
  const durationMs = typeof item.time === 'number' && Number.isFinite(item.time) && item.time > 0
    ? item.time : undefined
  return { id, url: item.url, type: item.type, trial: Boolean(item.freeTrialInfo), durationMs }
}

export async function getLyric(id: number, cookie: string) {
  const { body } = await lyric({ id, cookie })
  const result = body as { lrc?: { lyric?: string }; tlyric?: { lyric?: string } }
  return { lyric: result.lrc?.lyric, tlyric: result.tlyric?.lyric }
}
