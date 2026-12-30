import { createPinia, setActivePinia } from 'pinia'
import { effectScope, nextTick, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { usePlayback } from '../src/composables/usePlayback'
import { usePlayerStore } from '../src/stores/player'
import api from '../src/utils/request'

const local = vi.hoisted(() => ({ file: vi.fn(), artwork: vi.fn(), lyrics: vi.fn() }))
vi.mock('../src/stores/local', () => ({ useLocalLibrary: () => local }))
vi.mock('../src/utils/request', () => ({ default: { post: vi.fn() } }))

const file = new File(['fixture'], 'sample.wav')
const cover = new Blob(['art'])
const first = { id: -1, localKey: 'a', title: 'Test', artists: [], album: { id: 0, name: '' } }
const second = { ...first, id: -2, localKey: 'b' }

function setup() {
  setActivePinia(createPinia())
  const player = usePlayerStore()
  const scope = effectScope()
  const fullscreen = ref(true)
  const playback = scope.run(() => usePlayback(fullscreen, () => 'exhigh'))!
  return { player, scope, fullscreen, ...playback }
}

beforeEach(() => {
  vi.resetAllMocks()
  local.file.mockResolvedValue(file)
  local.artwork.mockResolvedValue(cover)
  local.lyrics.mockResolvedValue({ lyric: '[00:01.25]text' })
  vi.spyOn(URL, 'createObjectURL').mockImplementation(blob => blob === file ? 'blob:file' : 'blob:cover')
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

it('plays local files with local covers and LRC and frees both URLs on clear and disposal', async () => {
  const { player, scope, fullscreen, url, album, lyrics } = setup()
  player.listen(first)
  await nextTick()
  await nextTick()
  expect(url.value).toBe('blob:file')
  expect(album.value?.cover).toBe('blob:cover')
  expect(lyrics.value.lines[0]).toMatchObject({ timeMs: 1250, original: ['text'] })
  fullscreen.value = false
  await nextTick()
  expect(lyrics.value.lines).toHaveLength(0)
  player.clear()
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:file')
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:cover')
  player.listen(second)
  await nextTick()
  await nextTick()
  expect(local.lyrics).toHaveBeenCalledTimes(1)
  expect(api.post).not.toHaveBeenCalled()
  scope.stop()
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(4)
})

it('ignores stale file and lyric reads when switching from local to online', async () => {
  const { player, scope, url, lyrics } = setup()
  let finishFile!: (file: File) => void
  let finishLyric!: (data: { lyric: string }) => void
  local.file.mockReturnValueOnce(new Promise(resolve => { finishFile = resolve }))
  local.lyrics.mockReturnValueOnce(new Promise(resolve => { finishLyric = resolve }))
  vi.mocked(api.post).mockResolvedValue({ data: { url: 'online', lyric: '[00:02]new' } })
  player.listen(first)
  await nextTick()
  player.listen({ ...first, localKey: undefined, id: 1 })
  await nextTick()
  finishFile(file)
  finishLyric({ lyric: '[00:01]late' })
  await nextTick()
  await nextTick()
  expect(url.value).toBe('online')
  expect(lyrics.value.lines[0].original).toEqual(['new'])
  expect(URL.createObjectURL).not.toHaveBeenCalled()
  expect(local.artwork).not.toHaveBeenCalled()
  scope.stop()
})

it('never falls back to the network when permission or metadata is missing', async () => {
  const { player, scope, url, album, lyricStatus, error } = setup()
  local.file.mockRejectedValueOnce(new DOMException('', 'NotAllowedError'))
  local.artwork.mockRejectedValueOnce(new Error('missing'))
  local.lyrics.mockResolvedValue({})
  player.listen(first)
  await nextTick()
  expect(error.value).toContain('授权')
  expect(url.value).toBe('')
  player.select(0)
  await nextTick()
  await nextTick()
  expect(url.value).toBe('blob:file')
  expect(error.value).toBe('')
  expect(album.value?.cover).toBeUndefined()
  expect(lyricStatus.value).toContain('.lrc')
  expect(api.post).not.toHaveBeenCalled()
  scope.stop()
})

it('does not create a stale artwork URL after source removal', async () => {
  const { player, scope, url, album } = setup()
  let finish!: (art: Blob) => void
  local.artwork.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  player.listen(first)
  await nextTick()
  player.syncLocal([])
  finish(cover)
  await nextTick()
  expect(url.value).toBe('')
  expect(album.value).toBeUndefined()
  expect(URL.createObjectURL).toHaveBeenCalledTimes(1)
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1)
  expect(api.post).not.toHaveBeenCalled()
  scope.stop()
})
