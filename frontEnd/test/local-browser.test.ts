import { createRenderer, nextTick, reactive, shallowRef } from 'vue'
import { useLibraryView } from '../src/local/use-library-view'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { browseFolders, collections, columnText, groupNames } from '../src/local/catalog'
import { initialCriteria } from '../src/local/filters'
import { forgetViews, listScope, loadView, locationOf, sameLocation, saveView, tabOf, type ViewMemory } from '../src/local/view-memory'
import type { LocalTrack } from '../src/local/types'

const first: LocalTrack = {
  key: 'a/01.wav', rootId: 'a', path: '01.wav', title: 'First', artist: 'Recorder', album: 'Notes',
  genre: 'Indie / Folk; Folk', year: 1999, duration: 61, size: 1048576, modified: 100, format: 'WAV',
  hasLyrics: false, hasCover: false, bitrate: 320000, bitsPerSample: 16, sampleRate: 44100,
}
const second = { ...first, key: 'a/Part 1/02.wav', path: 'Part 1/02.wav', title: 'Second', year: 2000 }
const third = { ...second, key: 'b/Part 1/02.wav', rootId: 'b', title: 'Third', genre: '', year: undefined }
const deep = { ...first, key: 'a/Part 1/附录/04.wav', path: 'Part 1/附录/04.wav' }
const sibling = { ...first, key: 'a/Part 10/05.wav', path: 'Part 10/05.wav' }
const items = [first, second, third, deep, sibling]
const byKey = new Map(items.map(track => [track.key, track]))

it('separates same-named roots, direct files, nested folders and siblings with similar names', () => {
  const labels = new Map([['a', 'Music'], ['b', 'Music']])
  const top = browseFolders(items, labels, '', '')
  expect(top.files).toEqual([])
  expect(top.folders.map(f => [f.root, f.size])).toEqual([['a', 4], ['b', 1]])
  const a = browseFolders(items, labels, 'a', '')
  expect(a.files).toEqual([first])
  expect(a.folders.map(f => [f.path, f.size])).toEqual([['Part 1', 2], ['Part 10', 1]])
  const part = browseFolders(items, labels, 'a', 'Part 1')
  expect(part.files).toEqual([second])
  expect(part.folders[0].path).toBe('Part 1/附录')
  expect(browseFolders(items, labels, 'a', 'Part 1/附录').files).toEqual([deep])
})

it('groups genres once per track and keeps undated songs separate at decade boundaries', () => {
  expect(groupNames(first, 'genre')).toEqual(['Indie', 'Folk'])
  expect(groupNames(third, 'genre')).toEqual(['未知流派'])
  expect(collections([first, second, third], 'genre').find(group => group.title === 'Folk')?.items).toEqual([first, second])
  expect([first, second, third].map(track => groupNames(track, 'decade')[0])).toEqual(['1990 年代', '2000 年代', '未知年代'])
  expect(columnText(first, 'sampleRate')).toBe('44.1 kHz')
  expect(columnText(first, 'bitrate')).toBe('320 kbps')
  expect(columnText(first, 'count', 0)).toBe('0')
  expect(columnText(third, 'year')).toBe('—')
})

it('prevents rename or deletion of lists shared with another library while keeping all source keys intact', () => {
  const list = { id: 'list', keys: [second.key, third.key], name: '演示' }
  expect(listScope(list, 'a', byKey)).toEqual({ owned: false, visible: true, keys: [second.key] })
  expect(listScope(list, '', byKey)).toEqual({ owned: true, visible: true, keys: [second.key, third.key] })
  const local = { ...list, keys: [], rootId: 'a' }
  expect(listScope(local, 'b', byKey).visible).toBe(false)
  expect(listScope(local, 'a', byKey).owned).toBe(true)
})

const data = new Map<string, string>()
beforeEach(() => {
  data.clear()
  vi.stubGlobal('localStorage', {
    get length() { return data.size },
    key: (i: number) => [...data.keys()][i],
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
    removeItem: (k: string) => data.delete(k),
  })
})
afterEach(() => { vi.unstubAllGlobals() })
const state: ViewMemory = {
  current: { location: { view: 'album', album: 'Notes' }, page: 2, top: 200, order: 'album', query: 'test',
    criteria: { ...initialCriteria(), rules: [{ field: 'year', op: 'gte', value: '1999' }] } },
  trail: [{ location: { view: 'songs' }, page: 4, top: 150, order: 'path', query: '', criteria: initialCriteria() }],
  wall: true, columns: ['album', 'year'],
}

it('keeps aggregate, per-library, previous detail positions and column choices independent', () => {
  saveView('a', state)
  saveView('b', { ...state, columns: [], wall: false })
  saveView('', { ...state, trail: [] })
  expect(loadView('a')).toEqual(state)
  expect(loadView('b')?.columns).toEqual([])
  expect(loadView('')?.trail).toEqual([])
  forgetViews('a')
  expect(loadView('a')).toBeUndefined()
  expect(loadView('b')?.wall).toBe(false)
  localStorage.setItem('lf:remember-view', '0')
  expect(loadView('b')).toBeUndefined()
  forgetViews()
  saveView('b', state)
  expect([...data.keys()]).toEqual(['lf:remember-view'])
})

it('ignores broken state and does not allow a stored query to navigate to a different library', () => {
  localStorage.setItem('lf:view:a', '{')
  expect(loadView('a')).toBeUndefined()
  const query = { album: 'Notes', by: 'Recorder', view: 'album', root: 'b', other: 'test' }
  const clean = locationOf(query)
  expect(clean).toEqual({ album: 'Notes', by: 'Recorder', view: 'album' })
  expect(tabOf(clean)).toEqual('album')
  expect(sameLocation(clean, { view: 'album', by: 'Recorder', album: 'Notes' })).toBe(true)
  saveView('a', { ...state, current: { ...state.current, location: query } })
  expect(loadView('a')?.current.location).toEqual(clean)
  expect(tabOf(locationOf({ view: 'toString' }))).toBe('songs')
})

const route = reactive({ path: '/local', fullPath: '/local?root=a', query: { root: 'a' } as Record<string, string> })
const library = reactive({ ready: false, query: '', byId: new Map([['a', {}], ['b', {}]]), roots: ['a', 'b'], temporary: new Set() })
function navigate({ query }: { query: Record<string, string> }) {
  route.query = query
  route.fullPath = '/local?' + new URLSearchParams(query)
}
vi.mock('vue-router', () => ({ useRoute: () => route, useRouter: () => ({ push: navigate, replace: navigate }) }))
vi.mock('../src/stores/local', () => ({ useLocalLibrary: () => library }))

it('waits for the index, restores the prior detail after switching libraries and returns to the exact filtered page', async () => {
  vi.stubGlobal('window', { setTimeout, addEventListener: vi.fn(), removeEventListener: vi.fn() })
  saveView('a', state)
  const panel = { scrollTop: 0, scrollTo(_: number, top: number) { this.scrollTop = top }, querySelector: () => null }
  const renderer = createRenderer({
    insert() {}, remove() {}, createComment: () => ({}), createText: () => ({}), createElement: () => ({}),
    parentNode: () => null, nextSibling: () => null, patchProp() {}, setText() {}, setElementText() {},
  })
  let view!: ReturnType<typeof useLibraryView>
  const app = renderer.createApp({
    setup() {
      view = useLibraryView(shallowRef(panel as unknown as HTMLElement), () => {})
      return () => null
    },
  })
  const settle = async () => { await nextTick(); await nextTick() }
  app.mount({})
  try {
    expect(view.rootId.value).toBe('')
    library.ready = true
    await settle()
    expect(view.view.value).toBe('album')
    expect(route.query.root).toBe('a')
    expect(view.page.value).toBe(2)
    expect(panel.scrollTop).toBe(200)
    view.back()
    await settle()
    expect(view.view.value).toBe('songs')
    expect(view.sort.value).toBe('path')
    expect(view.page.value).toBe(4)
    expect(panel.scrollTop).toBe(150)
    library.query = 'Recorder'
    view.criteria.value.format = 'WAV'
    expect(view.page.value).toBe(1)
    view.changePage(3)
    panel.scrollTop = 340
    view.go('album', { album: 'Notes', by: 'Recorder' })
    await settle()
    expect(route.query.root).toBe('a')
    expect(library.query).toBe('')
    navigate({ query: { root: 'b' } })
    await settle()
    expect(view.wall.value).toBe(false)
    expect(view.view.value).toBe('songs')
    navigate({ query: { root: 'a' } })
    await settle()
    expect(view.view.value).toBe('album')
    expect(view.wall.value).toBe(true)
    view.back()
    await settle()
    expect(library.query).toBe('Recorder')
    expect(view.criteria.value.format).toBe('WAV')
    expect(view.page.value).toBe(3)
    expect(panel.scrollTop).toBe(340)
    expect(view.sort.value).toBe('path')
  } finally { app.unmount() }
})
