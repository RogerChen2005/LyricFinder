import { beforeEach, expect, it, vi } from 'vitest'
import type { ToolScope } from '../src/local/tool-scope'
import { matchScopedTracks, writeSelected, type MatchRow } from '../src/tools/folder-lyrics'
import { lyricBlob } from '../src/services/lyrics.service'

vi.mock('../src/services/lyrics.service', () => ({ lyricBlob: vi.fn() }))
const fetchLyric = vi.mocked(lyricBlob)
beforeEach(() => {
  fetchLyric.mockReset().mockImplementation(async id => new Blob([String(id)]))
})

function folder(names: string[]) {
  const files = new Map(names.map(name => [name, new Blob(['original'])]))
  const values = vi.fn(async function *() {
    for (const name of files.keys()) yield { name, kind: 'file' }
  })
  const handle = {
    values,
    async getFileHandle(name: string, options?: FileSystemGetFileOptions) {
      if (!files.has(name) && !options?.create) throw new DOMException('', 'NotFoundError')
      return {
        getFile: async () => files.get(name) ?? new Blob(),
        createWritable: async () => ({
          async write(blob: Blob) { files.set(name, blob) },
          async close() {},
        }),
      }
    },
  }
  return { files, handle, values }
}

function fixture() {
  const a = folder(['song.mp3', 'song.flac', 'extra.wav', 'old.mp3', 'old.LRC'])
  const b = folder(['song.mp3'])
  const root = folder(['demo.flac'])
  const permission = vi.fn(async () => 'granted')
  const paths = ['A/song.mp3', 'B/song.mp3', 'A/song.flac', 'A/old.mp3', 'B/gone.mp3', 'demo.flac']
  const scope: ToolScope = {
    name: 'collection',
    directory: {
      ...root.handle,
      requestPermission: permission,
      getDirectoryHandle: async (name: string) => name === 'A' ? a.handle : b.handle,
    } as unknown as FileSystemDirectoryHandle,
    tracks: paths.map((path, i) => ({
      key: 'root/' + path, rootId: 'root', path, artist: 'group', title: String(i), album: 'album',
      duration: 0, size: 8, modified: 0, format: 'MP3', hasCover: false, hasLyrics: false,
    })),
  }
  const rows: MatchRow[] = []
  const search = vi.fn(async (row: MatchRow) => {
    row.candidate = { id: Number(row.title) + 1, title: row.title, artists: [], album: { id: 1, name: 'album' } }
    row.status = 'ready'
  })
  const signal = new AbortController().signal
  const match = () => matchScopedTracks(scope, signal, search, row => rows.push(row))
  return { scope, a, b, root, permission, rows, search, match, signal }
}

it('limits automatic matching to selected paths and skips existing lyrics before any network call', async () => {
  const { a, b, permission, search, match, rows } = fixture()
  await match()
  expect(rows).toHaveLength(6)
  expect(search.mock.calls.map(([row]) => row.fileName).sort()).toEqual(['A/song.flac', 'A/song.mp3', 'B/song.mp3', 'demo.flac'])
  expect(rows.find(row => row.fileName === 'A/old.mp3')?.status).toBe('skipped')
  expect(rows.find(row => row.fileName === 'B/gone.mp3')?.status).toBe('readError')
  expect(a.values).toHaveBeenCalledTimes(1)
  expect(b.values).toHaveBeenCalledTimes(1)
  expect(permission).not.toHaveBeenCalled()
  expect(fetchLyric).not.toHaveBeenCalled()
})

it('writes to the right parent directories and reserves same-name targets only within their folder', async () => {
  const { a, b, root, permission, scope, match, rows, signal } = fixture()
  await match()
  const extra = { ...rows.find(row => row.status === 'ready')!, fileName: 'A/extra.wav' }
  const summary = await writeSelected([...rows, extra], scope, true, signal)
  expect(summary).toEqual({ done: 3, skipped: 1, failed: 0 })
  expect(permission).toHaveBeenCalledExactlyOnceWith({ mode: 'readwrite' })
  expect(['1', '3']).toContain(await a.files.get('song.lrc')!.text())
  expect(await b.files.get('song.lrc')!.text()).toBe('2')
  expect(await root.files.get('demo.lrc')!.text()).toBe('6')
  expect(a.files.has('extra.lrc')).toBe(false)
  expect(await a.files.get('old.LRC')!.text()).toBe('original')
  expect(root.files.size).toBe(2)
})

it('keeps the selection retryable when write permission is denied', async () => {
  const { scope, match, rows, signal, permission } = fixture()
  await match()
  permission.mockResolvedValueOnce('denied')
  await expect(writeSelected(rows, scope, true, signal)).rejects.toThrow('写入权限')
  expect(fetchLyric).not.toHaveBeenCalled()
  expect(rows.filter(row => row.status === 'ready')).toHaveLength(4)
})

it('rechecks directory contents after review and reports partial success', async () => {
  const { scope, a, b, root, match, rows, signal } = fixture()
  await match()
  a.files.set('Song.LRC', new Blob(['keep']))
  b.files.delete('song.mp3')
  const summary = await writeSelected(rows, scope, false, signal)
  expect(summary).toEqual({ done: 1, skipped: 2, failed: 1 })
  expect(fetchLyric).toHaveBeenCalledExactlyOnceWith(6, false, signal)
  expect(await a.files.get('Song.LRC')!.text()).toBe('keep')
  expect(a.files.has('song.lrc')).toBe(false)
  expect(b.files.has('song.lrc')).toBe(false)
  expect(root.files.has('demo.lrc')).toBe(true)
})
