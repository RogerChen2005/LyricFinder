import { artists, artist_album } from '@neteasecloudmusicapienhanced/api'
import { normalizeSong, type UpstreamSong } from '../lib/songs'
import { albumSummary } from './search.service'
import { ApiError } from '../session'

export async function artistInfo(id: number, cookie: string) {
  const { body } = await artists({ id, cookie })
  const artist = body.artist as { name: string; id: number; picUrl: string; briefDesc?: string }
  if (!artist) throw new ApiError(404, '未找到该歌手')
  return {
    info: { name: artist.name, id: artist.id, pic: artist.picUrl, description: artist.briefDesc ?? '' },
    songs: ((body.hotSongs ?? []) as UpstreamSong[]).map(normalizeSong),
  }
}

export async function artistAlbums(id: number, cookie: string, offset = 0) {
  const { body } = await artist_album({ id, offset, limit: 30, cookie })
  const albums = ((body.hotAlbums ?? []) as Parameters<typeof albumSummary>[0][]).map(albumSummary)
  return { albums, count: (body.artist as { albumSize?: number })?.albumSize ?? albums.length }
}
