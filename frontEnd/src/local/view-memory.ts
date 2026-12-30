import { columnLabels, defaultColumns, sorts, type Column, type Ordering } from './catalog'
import { fields, operations, type Criteria } from './filters'
import type { LocalList, LocalTrack } from './types'

export const tabs = {
  songs: '全部歌曲', album: '专辑', artist: '歌手', folder: '文件夹', genre: '流派', decade: '年代',
  favorites: '收藏', recent: '最近播放', lists: '本地歌单',
}
export type Tab = keyof typeof tabs
export type Order = Ordering | 'custom'
export type ViewQuery = Record<string, string>
export interface ViewPoint {
  location: ViewQuery
  page: number
  top: number
  order: Order
  query: string
  criteria: Criteria
}
export interface ViewMemory {
  current: ViewPoint
  trail: ViewPoint[]
  wall: boolean
  columns: Column[]
}

const prefix = 'lf:view:'
const key = (root: string) => prefix + (root || 'all')
const own = (object: object, key: string) => Object.prototype.hasOwnProperty.call(object, key)

// A stored view cannot switch libraries. Only the route may set the root.
export function locationOf(query: Record<string, unknown>): ViewQuery {
  const result: ViewQuery = {}
  for (const name of ['view', 'artist', 'album', 'by', 'list', 'genre', 'decade', 'branch', 'dir']) {
    const value = query[name]
    if (typeof value === 'string' && value && (name !== 'view' || own(tabs, value))) result[name] = value
  }
  return result
}

export function tabOf(query: ViewQuery): Tab {
  if (query.list) return 'lists'
  for (const name of ['album', 'artist', 'genre', 'decade'] as const) if (query[name]) return name
  return query.view && own(tabs, query.view) ? query.view as Tab : 'songs'
}

export function sameLocation(a: ViewQuery, b: ViewQuery) {
  return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => a[k] === b[k])
}

function validPoint(point: ViewPoint) {
  const c = point?.criteria
  return point?.location && typeof point.location === 'object' && typeof point.query === 'string' &&
    Number.isInteger(point.page) && point.page > 0 && Number.isFinite(point.top) && point.top >= 0 &&
    (point.order === 'custom' || own(sorts, point.order)) && c && typeof c.root === 'string' &&
    typeof c.format === 'string' && typeof c.tag === 'string' && typeof c.any === 'boolean' &&
    Array.isArray(c.rules) && c.rules.every(rule => rule && own(fields, rule.field) &&
      own(operations(rule.field), rule.op) && typeof rule.value === 'string')
}

export function loadView(root: string): ViewMemory | undefined {
  try {
    if (localStorage.getItem('lf:remember-view') === '0') return
    const data = JSON.parse(localStorage.getItem(key(root)) || 'null') as ViewMemory | null
    if (!data || !validPoint(data.current)) return
    const clean = (v: ViewPoint) => ({ ...v, location: locationOf(v.location) })
    return {
      current: clean(data.current),
      trail: Array.isArray(data.trail) ? data.trail.filter(validPoint).slice(-10).map(clean) : [],
      wall: data.wall === true,
      columns: Array.isArray(data.columns) ? [...new Set(data.columns.filter(col => own(columnLabels, col)))] : [...defaultColumns],
    }
  } catch { return }
}

export function saveView(root: string, data: ViewMemory) {
  try {
    if (localStorage.getItem('lf:remember-view') !== '0') localStorage.setItem(key(root), JSON.stringify(data))
  } catch { /* Browsing still works if storage is full or blocked. */ }
}

export function forgetViews(rootId?: string) {
  try {
    if (rootId !== undefined) localStorage.removeItem(key(rootId))
    else {
      for (let index = localStorage.length - 1; index >= 0; index--) {
        const name = localStorage.key(index)
        if (name?.startsWith(prefix)) localStorage.removeItem(name)
      }
    }
  } catch { /* Storage may be disabled. */ }
}

// Keep full list keys for edits. Only counts, covers and displayed songs are scoped.
export function listScope(list: LocalList, root: string, byKey: Map<string, LocalTrack>) {
  const keys = !root ? list.keys : list.keys.filter(k => byKey.get(k)?.rootId === root)
  return {
    keys,
    visible: !root || list.rootId === root || keys.length > 0,
    owned: !root || (list.rootId === root || (!list.rootId && keys.length > 0)) && keys.length === list.keys.length,
  }
}
