import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { useAppStore } from '../src/stores'
import { loadSettings } from '../src/stores/settings'
import { ElNotification } from 'element-plus'
import axios from '../src/utils/request'
import { DownloadQueue } from '../src/services/queue.service'
import { DirectoryWriter, runBatch } from '../src/services/files'
import { canDownload, matchTrack, writeSelected, type MatchRow } from '../src/tools/folder-lyrics'

vi.mock('../src/utils/request', () => ({ default: { post: vi.fn() } }))
vi.mock('element-plus', () => ({
  ElMessage: { info: vi.fn(), error: vi.fn(), success: vi.fn(), warning: vi.fn() },
  ElNotification: vi.fn()
}))

const post = vi.mocked(axios.post)
const song = { id: 42, title: 'Test', artists: [{ name: 'A', id: 1 }], album: { name: 'Demo', id: 2 } }
const local = { title: 'Test', artist: 'a', album: 'Demo' }
const row = (fileName: string, status: MatchRow['status'] = 'ready'): MatchRow =>
  ({ ...local, fileName, status, candidate: song })

function fakeDirectory() {
  const files = new Map<string, Blob>()
  const getFileHandle = vi.fn(async (name: string, opts?: FileSystemGetFileOptions) => {
    if (!files.has(name) && !opts?.create) throw new DOMException('', 'NotFoundError')
    if (!files.has(name)) files.set(name, new Blob())
    return {
      getFile: () => files.get(name),
      createWritable: () => ({
        write: (blob: Blob) => files.set(name, blob),
        close: () => {}
      })
    }
  })
  return { files, getFileHandle, dir: { getFileHandle } as unknown as FileSystemDirectoryHandle }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('localStorage', { getItem: () => null })
})
afterEach(() => { vi.unstubAllGlobals() })

describe('folder matching and local LRC export', () => {
  it('ranks by exact title, artist and album, requiring review for ties and alternate versions', () => {
    const live = { ...song, title: 'Test (Live)', id: 9 }
    const other = { ...song, album: { name: 'Other', id: 3 }, id: 8 }
    expect(matchTrack(local, [other, live, song])).toEqual({ candidate: song, status: 'ready' })
    expect(matchTrack(local, [live]).status).toBe('review')
    expect(matchTrack(local, [song, { ...song, id: 10 }]).status).toBe('review')
    expect(matchTrack({ ...local, artist: '' }, [song]).status).toBe('review')
    expect(matchTrack(local, []).status).toBe('unmatched')
  })

  it('writes only selected, confirmed rows, preserving prior lyrics and reporting failures separately', async () => {
    const { files, dir } = fakeDirectory()
    files.set('existing.lrc', new Blob(['original']))
    const rows = [row('unselected.mp3'), row('a.01.flac'), row('existing.wav'), row('failed.mp3'),
      row('review.mp3', 'review'), row('done.mp3', 'done'), row('missing.mp3')]
    post.mockResolvedValueOnce({ data: { lyric: '[00:00]A', tlyric: '[00:00]B' } })
      .mockResolvedValueOnce({ data: { lyric: 'other' } })
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ data: {} })
    const result = await writeSelected(rows.slice(1), dir, true, new AbortController().signal)
    expect(result).toEqual({ done: 1, skipped: 2, failed: 1 })
    expect(rows.map(row => row.status)).toEqual(['ready', 'done', 'skipped', 'failed', 'review', 'done', 'empty'])
    expect(canDownload(rows[3])).toBe(true)
    expect([...files.keys()]).toEqual(['existing.lrc', 'a.01.lrc'])
    expect(await files.get('a.01.lrc')!.text()).toBe('[00:00.000]A\n[00:00.000]B')
    expect(await files.get('existing.lrc')!.text()).toBe('original')
    expect(post).toHaveBeenCalledTimes(4)
    expect(post.mock.calls.every(([url]) => url === '/api/song/lyric')).toBe(true)
  })

  it('never treats a denied read as an absent file, and reserves a target across concurrent writes', async () => {
    const { files, dir, getFileHandle } = fakeDirectory()
    const writer = new DirectoryWriter(dir)
    getFileHandle.mockRejectedValueOnce(new DOMException('', 'NotAllowedError'))
    await expect(writer.save('x.lrc', new Blob(['ignored']))).rejects.toMatchObject({ name: 'NotAllowedError' })
    expect(getFileHandle).toHaveBeenCalledTimes(1)
    expect(await Promise.all([writer.save('x.lrc', new Blob(['A'])), writer.save('x.lrc', new Blob(['B']))]))
      .toEqual(['saved', 'skipped'])
    expect(await files.get('x.lrc')!.text()).toBe('A')
  })
})

describe('download queue', () => {
  it('does not start network requests or browser downloads when the directory picker is cancelled', async () => {
    const queue = new DownloadQueue()
    queue.add(song)
    vi.stubGlobal('window', { showDirectoryPicker: vi.fn().mockRejectedValue(new DOMException('', 'AbortError')) })
    await queue.downloadAll()
    expect(post).not.toHaveBeenCalled()
    expect(queue.items[0].status).toBe(0)
    expect(ElNotification).not.toHaveBeenCalled()
  })

  it('retries only failed jobs and exchanges an opaque ticket for the blob, exporting lyrics locally', async () => {
    const { files, dir } = fakeDirectory()
    vi.stubGlobal('window', { showDirectoryPicker: () => dir })
    const queue = reactive(new DownloadQueue())
    queue.add(song)
    queue.add(song)
    expect(queue.length).toBe(1)
    post.mockRejectedValueOnce(new Error('offline'))
    await queue.downloadAll()
    expect(queue.items[0]).toMatchObject({ status: 0, progress: 0, notice: '下载失败，可重试' })
    post.mockResolvedValueOnce({ data: { fileId: 'ticket', filename: 'test.mp3' } })
      .mockResolvedValueOnce({ data: new Blob(['file']) })
      .mockResolvedValueOnce({ data: { lyric: 'text' } })
    await queue.downloadAll()
    expect(post).toHaveBeenNthCalledWith(2, '/api/download/music', {
      query: { id: song.id }, options: { level: 'exhigh', mode: 0 }
    }, expect.objectContaining({ timeout: 180000 }))
    expect(post).toHaveBeenNthCalledWith(3, '/api/file', { fileId: 'ticket' },
      expect.objectContaining({ timeout: 300000, responseType: 'blob' }))
    expect(post).toHaveBeenNthCalledWith(4, '/api/song/lyric', { id: song.id }, expect.anything())
    expect(queue.length).toBe(0)
    expect(queue.completedItems[0].progress).toBe(100)
    expect(await files.get('test.lrc')!.text()).toBe('text')
    expect(await files.get('test.mp3')!.text()).toBe('file')
  })

  it('reports partial success instead of redownloading audio when optional lyrics fail', async () => {
    const { files, dir } = fakeDirectory()
    vi.stubGlobal('window', { showDirectoryPicker: () => dir })
    const queue = new DownloadQueue()
    queue.add(song)
    post.mockResolvedValueOnce({ data: { fileId: 'ticket', filename: 'test.mp3' } })
      .mockResolvedValueOnce({ data: new Blob(['file']) })
      .mockRejectedValueOnce(new Error('offline'))
    await queue.downloadAll()
    expect(queue.completedItems[0].notice).toContain('歌词下载失败')
    expect(files.size).toBe(1)
    expect(ElNotification).toHaveBeenCalledWith(expect.objectContaining({ type: 'warning' }))
  })

  it('limits work to three in-flight operations and stops scheduling after cancellation', async () => {
    let inFlight = 0
    let peak = 0
    const ids: number[] = []
    const controller = new AbortController()
    await runBatch([1, 2, 3, 4, 5, 6, 7], async id => {
      ids.push(id)
      peak = Math.max(peak, ++inFlight)
      await Promise.resolve()
      if (id === 4) controller.abort()
      inFlight--
    }, controller.signal)
    expect(peak).toBe(3)
    expect(ids).toEqual([1, 2, 3, 4, 5, 6])
  })
})

describe('application downloads', () => {
  it('discards invalid saved settings without losing supported options', () => {
    vi.stubGlobal('localStorage', { getItem: () => '{"mode":2,"level":"invalid","lyric":false,"quality":"hires"}' })
    expect(loadSettings()).toEqual({ background: '#797b80', mode: 0, quality: 'hires', level: 'exhigh', lyric: false, tlyric: true })
    vi.stubGlobal('localStorage', { getItem: () => 'invalid' })
    expect(loadSettings().lyric).toBe(true)
  })

  it('accepts only a hex color or the system preference for the backdrop', () => {
    for (const background of ['system', '#a4FF10', 'url(example)', null, 12]) {
      vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ background, lyric: false }) })
      expect(loadSettings()).toMatchObject({
        background: background === 'system' || background === '#a4FF10' ? background : '#797b80',
        lyric: false,
      })
    }
  })

  it('uses live settings and aborts old file requests before swapping accounts', async () => {
    const { files, dir } = fakeDirectory()
    vi.stubGlobal('window', { showDirectoryPicker: () => dir })
    setActivePinia(createPinia())
    const store = useAppStore()
    store.settings.level = 'lossless'
    store.queue.add(song)
    post.mockResolvedValueOnce({ data: { fileId: 'ticket', filename: 'test.mp3' } })
      .mockImplementationOnce(async () => {
        store.resetQueue()
        return { data: new Blob(['file']) }
      })
    await store.queue.downloadAll()
    expect(post.mock.calls[0][1]).toEqual({ query: { id: song.id }, options: { mode: 0, level: 'lossless' } })
    expect(post.mock.calls[1][2]?.signal?.aborted).toBe(true)
    expect(files.size).toBe(0)
    expect(store.queue.length).toBe(0)
    expect(store.queue.completedItems).toHaveLength(0)
    expect(ElNotification).not.toHaveBeenCalled()
  })
})
