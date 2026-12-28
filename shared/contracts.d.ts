export interface ArtistRef {
  name: string
  id: number
}

export interface AlbumRef {
  name: string
  id: number
  cover?: string
}

export interface SongRef {
  id: number
  title: string
  artists: ArtistRef[]
  album: AlbumRef
}

export interface SearchAlbum {
  id: number
  name: string
  cover_img: string
  count: number
  artist: string
}

export interface SearchPlaylist {
  id: number
  name: string
  cover_img: string
  creator: string
  count: number
}

export interface SearchArtist {
  id: number
  name: string
  img?: string
}

export interface UserInfo {
  userid: number
  nickname: string
  avatarUrl: string
  backgroundUrl: string
  signature: string
  isvip: boolean
  status: number
}

export interface PlaylistAccess {
  id: number
  count: number
  owned: boolean
  special: boolean
  subscribed: boolean
}

export interface LibraryItem extends PlaylistAccess {
  list_name: string
  img_url: string
}

export interface PlaylistDetail extends PlaylistAccess {
  name: string
  cover_img: string
  description: string
  creator: string
  create_time?: number
}

export interface AlbumDetail {
  name: string
  cover_img: string
  create_time: number
  count: number
  description: string
}

export interface ArtistDetail {
  name: string
  id: number
  pic: string
  description: string
}

export interface DiscoverList {
  name: string
  cover_img: string
  id: number
}

export type DiscoverSection =
  | { title: string; type: 'playlist'; items: DiscoverList[] }
  | { title: string; type: 'song'; items: SongRef[] }

export interface DiscoverResult {
  sections: DiscoverSection[]
}

export interface SessionStatus {
  profile: UserInfo | null
  serverConfigured: boolean
}

export interface SearchResults {
  songs: SongRef[]
  albums: SearchAlbum[]
  lists: SearchPlaylist[]
  artists: SearchArtist[]
  moreText: Record<string, string>
}
