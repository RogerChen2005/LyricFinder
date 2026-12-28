import type { ArtistRef, SongRef } from '../types'
import { artists_conv } from './artists'

type Album = { id: number; name: string; picUrl?: string }
export interface UpstreamSong {
  id: number
  name: string
  ar?: ArtistRef[]
  artists?: ArtistRef[]
  al?: Album
  album?: Album
}

// Search uses artists/album while the song and album APIs return ar/al.
export function normalizeSong(row: UpstreamSong): SongRef {
  const album = row.al ?? row.album
  return {
    id: row.id,
    title: row.name,
    artists: artists_conv(row.ar ?? row.artists ?? []),
    album: { id: album?.id ?? 0, name: album?.name ?? '', cover: album?.picUrl },
  }
}
