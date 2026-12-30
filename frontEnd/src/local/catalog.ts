import type { Listening, LocalTrack } from './types'

const compare = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' }).compare
export const artistName = (t: LocalTrack) => t.artist || '未知歌手'
export const albumName = (t: LocalTrack) => t.album || '未知专辑'
export const albumArtist = (t: LocalTrack) => t.albumArtist || artistName(t)

export const sorts = {
  title: '歌曲名称', artist: '歌手', album: '专辑曲序', path: '文件路径',
  added: '最近添加', modified: '最近修改', duration: '时长优先', count: '播放次数', last: '最近播放',
}
export type Ordering = keyof typeof sorts

export function orderTracks(tracks: LocalTrack[], order: Ordering, stats: Record<string, Listening>) {
  function rank(a: LocalTrack, b: LocalTrack) {
    switch (order) {
      case 'album': return compare(albumName(a), albumName(b)) || compare(albumArtist(a), albumArtist(b))
        || (a.disc || 1) - (b.disc || 1) || (a.track || 0) - (b.track || 0)
      case 'artist': return compare(artistName(a), artistName(b))
      case 'path': return compare(a.path, b.path)
      case 'duration': return b.duration - a.duration
      case 'added': return (b.added || 0) - (a.added || 0)
      case 'modified': return b.modified - a.modified
      case 'count': case 'last': return (stats[b.key]?.[order] || 0) - (stats[a.key]?.[order] || 0)
      default: return 0
    }
  }
  return [...tracks].sort((a, b) => rank(a, b) || compare(a.title, b.title) || compare(a.path, b.path))
}

export type Group = 'artist' | 'album' | 'genre' | 'decade'
export function groupNames(track: LocalTrack, group: Group): string[] {
  if (group === 'album') return [albumName(track)]
  if (group === 'artist') return [artistName(track)]
  if (group === 'decade') return [track.year ? Math.floor(track.year / 10) * 10 + ' 年代' : '未知年代']
  const names = track.genre?.split(/\s+\/\s+|[;；]/).map(value => value.trim()).filter(Boolean)
  return names?.length ? [...new Set(names)] : ['未知流派']
}

export function collections(tracks: LocalTrack[], group: Group) {
  const groups = new Map<string, { id: string; title: string; subtitle: string; items: LocalTrack[] }>()
  for (const track of tracks) {
    const subtitle = group === 'album' ? albumArtist(track) : ''
    for (const title of groupNames(track, group)) {
      const id = JSON.stringify([title, subtitle])
      if (!groups.has(id)) groups.set(id, { id, title, subtitle, items: [] })
      groups.get(id)!.items.push(track)
    }
  }
  return [...groups.values()].sort((a, b) => compare(a.title, b.title) || compare(a.subtitle, b.subtitle))
}

export interface FolderCard { id: string; title: string; size: number; root: string; path: string }

// Do not merge identically named folders from different drives. A folder's
// own rows are direct children, while its card counts all descendants.
export function browseFolders(tracks: LocalTrack[], names: Map<string, string>, root: string, path: string) {
  const prefix = path ? path + '/' : ''
  const folders = new Map<string, FolderCard>()
  const files: LocalTrack[] = []
  for (const track of tracks) {
    if (root && (track.rootId !== root || !track.path.startsWith(prefix))) continue
    const relative = track.path.slice(prefix.length)
    const slash = relative.indexOf('/')
    if (root && slash < 0) {
      files.push(track)
      continue
    }
    const title = root ? relative.slice(0, slash) : names.get(track.rootId) || '本地文件夹'
    const folder = root ? prefix + title : ''
    const id = JSON.stringify([track.rootId, folder])
    if (!folders.has(id)) folders.set(id, { id, title, size: 0, root: track.rootId, path: folder })
    folders.get(id)!.size++
  }
  return { files, folders: [...folders.values()].sort((a, b) => compare(a.title, b.title)) }
}

export const columnLabels = {
  album: '专辑', format: '格式', duration: '时长', year: '年份', genre: '流派', track: '曲序',
  size: '大小', bitrate: '码率', sampleRate: '采样率', bitsPerSample: '位深', count: '播放次数', path: '文件路径',
}
export type Column = keyof typeof columnLabels
export const defaultColumns: Column[] = ['album', 'format', 'duration']
export function columnText(t: LocalTrack, field: Column, count = 0) {
  switch (field) {
    case 'album': return albumName(t)
    case 'size': return sizeText(t.size)
    case 'duration': return duration(t.duration)
    case 'bitrate': return t.bitrate ? Math.round(t.bitrate / 1000) + ' kbps' : '—'
    case 'sampleRate': return t.sampleRate ? t.sampleRate / 1000 + ' kHz' : '—'
    case 'bitsPerSample': return t.bitsPerSample ? t.bitsPerSample + ' bit' : '—'
    case 'count': return String(count)
    default: return String(t[field] || '—')
  }
}

export function duration(seconds: number) {
  if (!(seconds > 0)) return '–:––'
  const minutes = Math.floor(seconds / 60)
  return minutes + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
}
export function lengthText(tracks: LocalTrack[]) {
  const total = Math.round(tracks.reduce((sum, track) => sum + (track.duration || 0), 0))
  if (total < 60) return total + ' 秒'
  return (total >= 3600 ? Math.floor(total / 3600) + ' 小时 ' : '') + Math.floor(total / 60) % 60 + ' 分钟'
}
export function sizeText(size: number) {
  return size >= 1024 ** 3 ? (size / 1024 ** 3).toFixed(2) + ' GB' : (size / 1024 ** 2).toFixed(1) + ' MB'
}

export function shuffled<T>(items: T[]) {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}
