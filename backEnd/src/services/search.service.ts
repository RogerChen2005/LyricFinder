import { cloudsearch } from '../lib/netease'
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

const categories = { list: 1000, song: 1, artist: 100, album: 10 } as const
type Category = keyof typeof categories

export async function find(category: Category | 'all', query: { key: string; offset?: number }, cookie: string) {
  const params = { keywords: query.key.trim(), offset: query.offset ?? 0, cookie }
  async function page(kind: Category, limit: number): Promise<Results> {
    const { body } = await cloudsearch({ ...params, type: categories[kind], limit })
    if (body.code !== 200) throw new ApiError(502, '搜索暂时不可用')
    return (body.result ?? {}) as Results
  }

  if (category === 'all') {
    // cloudsearch returns an empty result for type 1018. Keep successful sections
    // visible even if another category is temporarily unavailable.
    const preview = (kind: Category) => page(kind, 5).catch(() => undefined)
    const [song, album, artist, list] = await Promise.all([
      preview('song'), preview('album'), preview('artist'), preview('list'),
    ])
    if (!song && !album && !artist && !list) throw new ApiError(502, '搜索暂时不可用')
    return {
      songs: (song?.songs ?? []).map(normalizeSong),
      albums: (album?.albums ?? []).map(albumSummary),
      artists: (artist?.artists ?? []).map(artistSummary),
      lists: (list?.playlists ?? []).map(playlistSummary),
      moreText: { song: '更多单曲', album: '更多专辑', list: '更多歌单', artist: '更多歌手' },
    } satisfies SearchResults
  }

  const result = await page(category, 30)
  switch (category) {
    case 'song': return { songs: (result.songs ?? []).map(normalizeSong), count: result.songCount ?? 0 }
    case 'album': return { albums: (result.albums ?? []).map(albumSummary), count: result.albumCount ?? 0 }
    case 'artist': return { artists: (result.artists ?? []).map(artistSummary), count: result.artistCount ?? 0 }
    case 'list': return { lists: (result.playlists ?? []).map(playlistSummary), count: result.playlistCount ?? 0 }
  }
}
