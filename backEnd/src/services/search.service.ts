import { search } from '@neteasecloudmusicapienhanced/api'
import { normalizeSong, type UpstreamSong } from '../lib/songs'
import { ApiError } from '../session'
import type { SearchAlbum, SearchPlaylist, SearchArtist, SearchResults } from '../types'

type Album = { id: number; name: string; picUrl: string; size: number; artist?: { name: string } }
type Playlist = { id: number; name: string; coverImgUrl: string; creator?: { nickname: string }; trackCount: number }
type Artist = { id: number; name: string; img1v1Url?: string; picUrl?: string }
type Results = {
  songs?: UpstreamSong[]; songCount?: number
  albums?: Album[]; albumCount?: number
  playlists?: Playlist[]; playlistCount?: number
  artists?: Artist[]; artistCount?: number
  song?: { songs?: UpstreamSong[]; moreText?: string }
  album?: { albums?: Album[]; moreText?: string }
  playList?: { playLists?: Playlist[]; moreText?: string }
  artist?: { artists?: Artist[]; moreText?: string }
}

export function albumSummary(a: Album): SearchAlbum {
  return { id: a.id, name: a.name, cover_img: a.picUrl, count: a.size, artist: a.artist?.name ?? '' }
}
function playlistSummary(p: Playlist): SearchPlaylist {
  return { id: p.id, name: p.name, cover_img: p.coverImgUrl, creator: p.creator?.nickname ?? '', count: p.trackCount }
}
function artistSummary(a: Artist): SearchArtist {
  return { id: a.id, name: a.name, img: a.img1v1Url || a.picUrl }
}

const categories = { all: 1018, list: 1000, song: 1, artist: 100, album: 10 } as const
export async function find(category: keyof typeof categories, query: { key: string; offset?: number }, cookie: string) {
  const { body } = await search({ keywords: query.key.trim(), offset: query.offset ?? 0, limit: 30, type: categories[category], cookie })
  if (body.code !== 200) throw new ApiError(502, '搜索暂时不可用')
  const result = (body.result ?? {}) as Results
  switch (category) {
    case 'song': return { songs: (result.songs ?? []).map(normalizeSong), count: result.songCount ?? 0 }
    case 'album': return { albums: (result.albums ?? []).map(albumSummary), count: result.albumCount ?? 0 }
    case 'artist': return { artists: (result.artists ?? []).map(artistSummary), count: result.artistCount ?? 0 }
    case 'list': return { lists: (result.playlists ?? []).map(playlistSummary), count: result.playlistCount ?? 0 }
    case 'all': return {
      songs: (result.song?.songs ?? []).map(normalizeSong),
      albums: (result.album?.albums ?? []).map(albumSummary),
      artists: (result.artist?.artists ?? []).map(artistSummary),
      lists: (result.playList?.playLists ?? []).map(playlistSummary),
      moreText: {
        song: result.song?.moreText || '更多单曲',
        album: result.album?.moreText || '更多专辑',
        list: result.playList?.moreText || '更多歌单',
        artist: result.artist?.moreText || '更多歌手',
      },
    } satisfies SearchResults
  }
}
