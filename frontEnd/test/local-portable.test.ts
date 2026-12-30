import { expect, it, vi } from 'vitest'
import { CACHE_DIR, cacheSize, clearPortable, portableDirectory, readPortable, readThumbnail, writePortable, writeThumbnail } from '../src/local/portable'
import type { LibraryRoot, LocalTrack } from '../src/local/types'

const track: LocalTrack = {
  key: 'old/Album/a.mp3', rootId: 'old', path: 'Album/a.mp3', format: 'MP3', title: '歌曲', artist: '作者',
  album: 'Album', albumArtist: '乐队', duration: 3.5, year: 2025, track: 2, genre: 'Dance', size: 1234,
  modified: 100, added: 103, hasCover: true, embeddedCover: false, coverPath: 'Album/cover.jpg', coverModified: 101,
  hasLyrics: true, lyricPath: 'Album/A.LRC', embeddedLyrics: true, bitrate: 320000, sampleRate: 44100,
}
const jpeg = new Blob([new Uint8Array([255, 216, 255, 1, 2, 255, 217])], { type: 'image/jpeg' })
const indexPath = CACHE_DIR + '/index.json'
const listPath = CACHE_DIR + '/playlists.json'

function fixture() {
  const files = new Map<string, File>()
  const folders = new Set<string>()
  const writes: string[] = []
  const fail = { close: false }
  const abort = vi.fn(async () => {})
  const requestPermission = vi.fn()
  const missing = () => { throw new DOMException('Missing', 'NotFoundError') }
  function put(path: string, data: Blob | string) {
    files.set(path, new File([data], path.split('/').pop()!))
  }
  function folder(prefix: string): FileSystemDirectoryHandle {
    const file = (path: string) => ({
      name: path.slice(prefix.length), kind: 'file',
      getFile: async () => files.get(path) ?? missing(),
      createWritable: async () => {
        let staged: string | Blob
        return {
          write: async (input: string | Blob) => { staged = input },
          close: async () => {
            if (fail.close) throw new Error('disk full')
            writes.push(path)
            put(path, staged)
          },
          abort,
        }
      },
    })
    return {
      kind: 'directory', name: prefix.split('/').at(-2), requestPermission,
      getDirectoryHandle: async (name: string, opts?: FileSystemGetDirectoryOptions) => {
        const path = prefix + name
        if (files.has(path)) throw new DOMException('Wrong type', 'TypeMismatchError')
        if (opts?.create) folders.add(path)
        return folders.has(path) ? folder(path + '/') : missing()
      },
      getFileHandle: async (name: string, opts?: FileSystemGetFileOptions) => {
        const path = prefix + name
        if (!files.has(path) && !opts?.create) missing()
        return file(path)
      },
      async *values() {
        for (const path of [...files.keys(), ...folders]) {
          if (path.startsWith(prefix) && !path.slice(prefix.length).includes('/')) {
            yield files.has(path) ? file(path) : folder(path + '/')
          }
        }
      },
      removeEntry: async (name: string, options?: FileSystemRemoveOptions) => {
        expect(options?.recursive).toBeFalsy()
        const path = prefix + name
        if (files.delete(path)) return
        if ([...files.keys(), ...folders].some(p => p.startsWith(path + '/'))) throw new Error('Not empty')
        if (!folders.delete(path)) missing()
      },
    } as unknown as FileSystemDirectoryHandle
  }
  const source = folder('')
  const root: LibraryRoot = { id: 'old', name: 'private', source, tracks: [track], scannedAt: 555, skipped: 2 }
  return { root, source, files, folders, put, writes, abort, fail, requestPermission }
}

it('does not create or request access to a disabled cache, and never takes over an unknown folder', async () => {
  const { root, source, folders, files, writes, put, requestPermission } = fixture()
  expect(await readPortable(source, 'new')).toBeUndefined()
  expect(await readThumbnail(source, track)).toBeUndefined()
  await writeThumbnail(source, track, jpeg)
  await clearPortable(source)
  expect(await cacheSize(source)).toBe(0)
  expect(folders.size).toBe(0)
  folders.add(CACHE_DIR)
  put(indexPath, 'foreign')
  await expect(readPortable(source, 'a')).rejects.toThrow('无法识别')
  await expect(cacheSize(source)).rejects.toThrow('无法识别')
  await expect(writePortable(root)).rejects.toThrow('无法识别')
  await expect(clearPortable(source)).rejects.toThrow('无法识别')
  expect(await files.get(indexPath)!.text()).toBe('foreign')
  expect(writes).toEqual([])
  expect(requestPermission).not.toHaveBeenCalled()
})

it('exports only portable metadata and rebinds imported tracks to the receiving root', async () => {
  const { root, source, files, put, requestPermission } = fixture()
  root.tracks = [Object.assign({}, track, { secret: 'hidden', audio: jpeg })]
  await writePortable(root)
  expect((await portableDirectory(source))?.name).toBe('.lf_cache')
  const payload = JSON.parse(await files.get(indexPath)!.text())
  expect(JSON.stringify(payload)).not.toMatch(/rootId|key|secret|audio|private/)
  Object.assign(payload.tracks[0], { rootId: 'foreign', key: '//external', unrelated: true })
  put(indexPath, JSON.stringify(payload))
  expect(await readPortable(source, 'new')).toEqual({
    tracks: [{ ...track, rootId: 'new', key: 'new/Album/a.mp3' }], scannedAt: 555, skipped: 2,
  })
  expect(requestPermission).not.toHaveBeenCalled()
})

it('round-trips a multi-chunk catalog and rejects oversized imports before parsing', async () => {
  const { root, source, files } = fixture()
  root.tracks = Array.from({ length: 2000 }, (_, i) => ({
    ...track, path: `Album/${i}.mp3`, lyricPath: `Album/${i}.lrc`, key: `old/Album/${i}.mp3`,
  }))
  await writePortable(root)
  expect(files.get(indexPath)!.size).toBeGreaterThan(512 * 1024)
  const restored = await readPortable(source, 'copy')
  expect(restored?.tracks).toHaveLength(root.tracks.length)
  expect(restored?.tracks[1999].key).toBe('copy/Album/1999.mp3')
  const arrayBuffer = vi.fn()
  files.set(indexPath, { size: 65 * 1024 * 1024, arrayBuffer } as unknown as File)
  await expect(readPortable(source, 'old')).rejects.toThrow('缓存索引损坏')
  expect(arrayBuffer).not.toHaveBeenCalled()
})

it('rejects malicious paths, duplicate paths and invalid fields and can rebuild a truncated index', async () => {
  const { root, source, files, put } = fixture()
  await writePortable(root)
  const payload = JSON.parse(await files.get(indexPath)!.text())
  for (const change of [
    { path: '/a.mp3' }, { path: '../a.mp3' }, { path: 'd/./a.mp3' }, { path: 'd//a.mp3' },
    { path: 'C:\\Users\\a.mp3' }, { path: '.lf_cache/audio.mp3' }, { path: 'audio.txt' },
    { lyricPath: 'Album/../other.lrc' }, { coverPath: 'other/cover.jpg' }, { coverPath: 'Album/cover.html' },
    { duration: '3' }, { modified: -1 }, { title: {} }, { size: 1.2 }, { hasCover: 0 }, { year: null },
  ]) {
    put(indexPath, JSON.stringify({ ...payload, tracks: [{ ...payload.tracks[0], ...change }] }))
    await expect(readPortable(source, 'root')).rejects.toThrow('缓存索引损坏')
  }
  put(indexPath, JSON.stringify({ ...payload, tracks: [...payload.tracks, ...payload.tracks], count: 2 }))
  await expect(readPortable(source, 'root')).rejects.toThrow('缓存索引损坏')
  put(indexPath, '{"app":')
  await expect(readPortable(source, 'root')).rejects.toThrow('缓存索引损坏')
  await writePortable(root)
  expect((await readPortable(source, 'old'))?.tracks).toEqual([track])
})

it('keys JPEGs by relative location, content stamps and sidecar and prunes only after successful replacement', async () => {
  const { root, source, files, put, fail, abort } = fixture()
  await writePortable(root)
  await expect(writeThumbnail(source, track, new Blob(['not a JPEG']))).rejects.toThrow('JPEG')
  await writeThumbnail(source, track, jpeg)
  expect((await readThumbnail(source, track))?.size).toBe(jpeg.size)
  for (const change of [
    { path: 'b.mp3' }, { size: 1 }, { modified: 55 }, { coverPath: 'folder.png' }, { coverModified: 111 },
  ]) expect(await readThumbnail(source, { ...track, ...change })).toBeUndefined()
  const foreign = CACHE_DIR + '/thumbs/other.jpg'
  put(foreign, jpeg)
  root.tracks = [{ ...track, coverModified: 111 }]
  fail.close = true
  await expect(writePortable(root)).rejects.toThrow('disk full')
  expect(abort).toHaveBeenCalledOnce()
  expect((await readThumbnail(source, track))?.size).toBe(jpeg.size)
  expect((await readPortable(source, 'old'))?.tracks[0].coverModified).toBe(101)
  fail.close = false
  await writePortable(root, false)
  expect((await readThumbnail(source, track))?.size).toBe(jpeg.size)
  await writePortable(root)
  expect(await readThumbnail(source, track)).toBeUndefined()
  expect(files.has(foreign)).toBe(true)
})

it('counts and clears only owned images, playlists and index, including renamed copies of a root', async () => {
  const { root, source, files, folders, put } = fixture()
  await writePortable(root)
  for (let i = 1; i <= 4; i++) await writeThumbnail(source, { ...track, size: i }, jpeg)
  put(listPath, JSON.stringify({ app: 'LyricFinder', version: 1, lists: [] }))
  expect(await cacheSize(source)).toBe(files.get(indexPath)!.size + 4 * jpeg.size + files.get(listPath)!.size)
  await clearPortable(source)
  expect(files.size).toBe(0)
  expect(folders.size).toBe(0)
  await writePortable(root)
  put(listPath, JSON.stringify({ app: 'foreign', version: 1, lists: [] }))
  put(CACHE_DIR + '/notes.txt', 'keep')
  expect(await cacheSize(source)).toBe(files.get(indexPath)!.size)
  await clearPortable(source)
  expect(files.has(listPath)).toBe(true)
  expect(files.has(CACHE_DIR + '/notes.txt')).toBe(true)
  expect(await cacheSize(source)).toBe(0)
  expect(await readPortable(source, 'new')).toBeUndefined()
})
