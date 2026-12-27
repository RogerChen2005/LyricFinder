import { createPinia, setActivePinia } from 'pinia'
import { effectScope, nextTick, ref } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { usePlayerStore } from '../src/stores/player'
import { usePlayback } from '../src/composables/usePlayback'
import axios from '../src/utils/request'

vi.mock('../src/utils/request', () => ({ default: { post: vi.fn() } }))

const rows = [1, 2, 3].map(id => ({ id, title: String(id), artists: [], album: { id, name: '', cover: 'test' } }))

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
