import { createPinia, setActivePinia } from 'pinia'
import { createSSRApp, effectScope, nextTick, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { detailLink, trackKey, usePlayerStore } from '../src/stores/player'
import PlaybackQueue from '../src/components/PlaybackQueue.vue'
import { usePlayback } from '../src/composables/usePlayback'
import axios from '../src/utils/request'

vi.mock('../src/utils/request', () => ({ default: { post: vi.fn() } }))

const rows = [1, 2, 3].map(id => ({ id, title: String(id), artists: [], album: { id, name: '', cover: 'test' } }))
const files = ['a', 'b'].map(key => ({ ...rows[0], id: -1, localKey: key }))

describe('playback', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('handles empty playlists, removal before and at the last track, and keeps the source intact', () => {
    const player = usePlayerStore()
    player.listen_all([])
    player.advance(1, false)
    expect(player.song).toBeUndefined()
    player.listen_all(rows)
    player.advance(-1, false)
    player.remove(0)
    expect(player.song?.id).toBe(3)
    player.remove(1)
    expect(player.song?.id).toBe(2)
    player.remove(0)
    expect(player.position).toBe(-1)
    expect(rows).toHaveLength(3)
  })

  it('queues an existing song next without interrupting the current one', () => {
    const player = usePlayerStore()
    player.listen_all(rows)
    player.listen(rows[1])
    const revision = player.revision
    player.next(rows[0])
    expect(player.revision).toBe(revision)
    expect(player.song?.id).toBe(2)
    player.advance(1, false)
    expect(player.song?.id).toBe(1)
  })

  it('keeps distinct local paths, appends only new tracks and plays from a selected index', () => {
    const player = usePlayerStore()
    expect(player.enqueue([files[0], rows[0], files[0], files[1]])).toBe(3)
    expect(player.song).toBeUndefined()
    expect(player.enqueue([rows[1], rows[0], files[1]])).toBe(1)
    expect(player.playlist.map(trackKey)).toEqual(['a', 1, 'b', 2])
    player.listen(files[1])
    expect(player.position).toBe(2)
    player.next(files[0])
    expect(player.song?.localKey).toBe('b')
    player.advance(1, false)
    expect(player.song?.localKey).toBe('a')
    player.listen_all(files, 1)
    expect(player.song?.localKey).toBe('b')
    player.listen_all(files, 100)
    expect(player.song?.localKey).toBe('a')
  })

  it('refreshes metadata in place and stops a removed local track without starting online playback', () => {
    const player = usePlayerStore()
    player.listen_all([files[0], files[1], rows[0]], 1)
    const revision = player.revision
    player.syncLocal([{ ...files[1], title: 'renamed', id: -9 }])
    expect(player.song).toMatchObject({ localKey: 'b', title: 'renamed', id: -9 })
    expect(player.position).toBe(0)
    expect(player.revision).toBe(revision)
    player.syncLocal([])
    expect(player.song).toBeUndefined()
    expect(player.revision).toBe(revision + 1)
    expect(player.playlist).toEqual([rows[0]])
    player.listen_all([files[0], rows[0]], 1)
    const onlineRevision = player.revision
    player.syncLocal([])
    expect(player.song).toEqual(rows[0])
    expect(player.revision).toBe(onlineRevision)
  })

  it('routes local artists and albums to the library', () => {
    const item = { name: '音 & 声', id: 7 }
    expect(detailLink('artist', item, 'a')).toEqual({ path: '/local', query: { artist: item.name } })
    expect(detailLink('album', item, 'a')).toEqual({ path: '/local', query: { album: item.name } })
    expect(detailLink('album', item, 'a/Music/song.flac', 'Artist')).toEqual({
      path: '/local', query: { root: 'a', album: item.name, by: 'Artist' },
    })
    expect(detailLink('album', item)).toEqual({ path: '/album', query: { id: 7 } })
  })

  it('opens a bounded window containing the current track deep in a large library', async () => {
    const pinia = createPinia()
    const player = usePlayerStore(pinia)
    player.listen_all(Array.from({ length: 4000 }, (_, i) => ({
      ...files[0], localKey: String(i), id: -(i + 1), title: 'Track ' + i,
    })), 3721)
    const app = createSSRApp(PlaybackQueue, { visible: true, playing: false }).use(pinia)
    app.component('app-icon', () => null)
    app.component('router-link', () => null)
    const html = await renderToString(app)
    expect(html.match(/<li /g)).toHaveLength(100)
    expect(html).toContain('aria-setsize="4000"')
    expect(html).toContain('aria-posinset="3722"')
    expect(html).toContain('aria-label="播放 Track 3721" aria-current="true"')
  })

  it('rejects stale audio and lyrics after switching tracks or closing fullscreen', async () => {
    const player = usePlayerStore()
    const scope = effectScope()
    const fullscreen = ref(true)
    const pending = new Map<string, (data: object) => void>()
    vi.mocked(axios.post).mockImplementation((url, body) => new Promise(resolve => {
      pending.set(url + (body as { id: number }).id, data => resolve({ data }))
    }))
    const playback = scope.run(() => usePlayback(fullscreen, () => 'exhigh'))!
    player.listen(rows[0])
    await nextTick()
    player.listen(rows[1])
    await nextTick()
    for (const id of [2, 1]) {
      pending.get('/api/song/url' + id)!({ url: 'track' + id })
      pending.get('/api/song/lyric' + id)!({ lyric: '[00:00]' + id })
      await nextTick()
      await nextTick()
    }
    expect(playback.url.value).toBe('track2')
    expect(playback.lyrics.value.lines[0].original).toEqual(['2'])
    fullscreen.value = false
    await nextTick()
    expect(playback.lyrics.value.lines).toHaveLength(0)
    scope.stop()
  })
})
