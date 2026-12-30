export type LocalSource = FileSystemDirectoryHandle | Map<string, File>

export interface LocalTrack {
  key: string
  rootId: string
  path: string
  title: string
  artist: string
  album: string
  albumArtist?: string
  genre?: string
  year?: number
  disc?: number
  track?: number
  duration: number
  size: number
  modified: number
  format: string
  hasCover: boolean
  hasLyrics: boolean
  embeddedCover?: boolean
  embeddedLyrics?: boolean
  lyricPath?: string
  coverPath?: string
  coverModified?: number
  bitrate?: number
  sampleRate?: number
  bitsPerSample?: number
  added?: number
}

export interface LibraryRoot {
  id: string
  name: string
  source: LocalSource
  tracks: LocalTrack[]
  scannedAt: number
  addedAt?: number
  skipped: number
  portable?: boolean
  portableAt?: number
  autoRefresh?: boolean
}

export interface LocalList {
  id: string
  rootId?: string
  name: string
  keys: string[]
}

export interface Listening {
  count: number
  last: number
}

export interface Preferences {
  revision?: number
  presets?: import('./filters').Preset[]
  favorites: string[]
  history: Record<string, Listening>
  lists: LocalList[]
}
