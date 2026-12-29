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

export function collections(tracks: LocalTrack[], group: 'artist' | 'album') {
  const groups = new Map<string, { id: string; title: string; subtitle: string; items: LocalTrack[] }>()
  for (const track of tracks) {
    const title = group === 'album' ? albumName(track) : artistName(track)
    const subtitle = group === 'album' ? albumArtist(track) : ''
    const id = JSON.stringify([title, subtitle])
    if (!groups.has(id)) groups.set(id, { id, title, subtitle, items: [] })
    groups.get(id)!.items.push(track)
  }
  return [...groups.values()].sort((a, b) => compare(a.title, b.title) || compare(a.subtitle, b.subtitle))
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
