import type { Listening, LocalTrack } from './types'

export const texts = {
  title: '歌名', artist: '歌手', album: '专辑', albumArtist: '专辑歌手',
  genre: '流派', path: '相对路径', format: '文件格式',
}
export const numbers = {
  year: '发行年份', duration: '时长（秒）', size: '大小（MB）', bitrate: '码率（kbps）',
  sampleRate: '采样率（Hz）', bitsPerSample: '位深（bit）', disc: '碟号', track: '曲序',
  count: '播放次数', days: '距上次播放（天）', age: '入库天数',
}
export const flags = {
  hasCover: '有封面', embeddedCover: '有内嵌封面', coverPath: '有外置封面',
  hasLyrics: '有歌词', embeddedLyrics: '有内嵌歌词', lyricPath: '有 LRC 文件', favorite: '已收藏',
}
export const fields = { ...texts, ...numbers, ...flags }
export type Field = keyof typeof fields
export const textOps = { contains: '包含', excludes: '不包含', eq: '等于', neq: '不等于', empty: '为空', present: '非空' }
export const numberOps = { gte: '至少', lte: '至多', gt: '大于', lt: '小于', eq: '等于', empty: '未知', present: '已知' }
export const flagOps = { yes: '是', no: '否' }
type Operation = keyof typeof textOps | keyof typeof numberOps | keyof typeof flagOps
export interface Rule { field: Field; op: Operation; value: string }
export interface Criteria {
  root: string
  format: string
  tag: '' | 'lyrics' | 'noLyrics' | 'cover' | 'noCover' | 'noAlbum' | 'noArtist' | 'unplayed' | 'favorite'
  any: boolean
  rules: Rule[]
}
export interface Preset { name: string; criteria: Criteria; query: string }

export const initialCriteria = (): Criteria => ({ root: '', format: '', tag: '', any: false, rules: [] })
export const activeRule = (rule: Rule) => ['empty', 'present', 'yes', 'no'].includes(rule.op) || !!rule.value.trim()
export function operations(field: Field) {
  return field in flags ? flagOps : field in numbers ? numberOps : textOps
}

const normalize = (text: string) => text.normalize('NFKC').trim().toLowerCase()
function daysSince(time: number | undefined, now: number) {
  return time ? Math.max(0, Math.floor((now - time) / 86400000)) : undefined
}

type Facts = { favorites: Set<string>; history: Record<string, Listening> }
function fieldValue(track: LocalTrack, field: Field, facts: Facts, now: number) {
  switch (field) {
    case 'favorite': return facts.favorites.has(track.key)
    case 'count': return facts.history[track.key]?.count || 0
    case 'days': return daysSince(facts.history[track.key]?.last, now)
    case 'age': return daysSince(track.added, now)
    case 'duration': return track.duration || undefined
    case 'size': return track.size / 1024 ** 2
    case 'bitrate': return track.bitrate && Math.round(track.bitrate / 1000)
    default: return track[field]
  }
}

function testRule(rule: Rule, facts: Facts, now: number) {
  const text = normalize(rule.value)
  const number = Number(text)
  return (track: LocalTrack) => {
    const actual = fieldValue(track, rule.field, facts, now)
    if (rule.op === 'yes' || rule.op === 'no') return Boolean(actual) === (rule.op === 'yes')
    const missing = actual == null || actual === ''
    if (rule.op === 'empty' || rule.op === 'present') return missing === (rule.op === 'empty')
    if (missing) return false
    if (typeof actual === 'number') {
      switch (rule.op) {
        case 'gt': return actual > number
        case 'lt': return actual < number
        case 'gte': return actual >= number
        case 'lte': return actual <= number
        default: return actual === number
      }
    }
    const value = normalize(String(actual))
    switch (rule.op) {
      case 'contains': return value.includes(text)
      case 'excludes': return !value.includes(text)
      case 'neq': return value !== text
      default: return value === text
    }
  }
}

export function filterTracks(tracks: LocalTrack[], query: string, criteria: Criteria, facts: Facts, now = Date.now()) {
  const { root, format, tag, any, rules } = criteria
  const words = normalize(query).split(/\s+/).filter(Boolean)
  const tests = rules.filter(activeRule).map(rule => testRule(rule, facts, now))
  return tracks.filter(track => {
    if (root && track.rootId !== root || format && track.format !== format) return false
    if (tag === 'lyrics' && !track.hasLyrics || tag === 'noLyrics' && track.hasLyrics) return false
    if (tag === 'cover' && !track.hasCover || tag === 'noCover' && track.hasCover) return false
    if (tag === 'noAlbum' && track.album || tag === 'noArtist' && track.artist) return false
    if (tag === 'unplayed' && facts.history[track.key] || tag === 'favorite' && !facts.favorites.has(track.key)) return false
    if (tests.length && !(any ? tests.some(test => test(track)) : tests.every(test => test(track)))) return false
    if (!words.length) return true
    const text = normalize([track.title, track.artist, track.albumArtist, track.album, track.path, track.genre, track.year].join(' '))
    return words.every(word => text.includes(word))
  })
}
