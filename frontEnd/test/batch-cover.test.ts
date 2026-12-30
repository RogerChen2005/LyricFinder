import { afterEach, describe, expect, it, vi } from 'vitest'
import { matchAlbum, saveCovers, scanCovers, selection, type CoverRow } from '../src/tools/batch-cover'
import * as cover from '../src/tools/cover'
import { replaceTrack } from '../src/tools/cover-backup'
import type { LocalTrack } from '../src/local/types'

const album = { id: 3, name: 'Test', artist: 'Demo', count: 10, cover_img: '' }
const signal = new AbortController().signal

describe('matching and selection', () => {
  it('normalizes case, spaces and full-width text, keeping editions distinct', () => {
    const other = { ...album, name: 'Test (Live)' }
    expect(matchAlbum('ＴＥＳＴ ', ' demo', [other, album])).toEqual({ candidate: album, status: 'exact' })
    expect(matchAlbum('Test', 'Demo', [other]).status).toBe('review')
    expect(matchAlbum('Test', 'Demo', [album, { ...album, id: 4 }]).status).toBe('review')
    expect(matchAlbum('Test', 'Other', [album]).status).toBe('review')
    expect(matchAlbum('Test', '', []).status).toBe('missing')
  })
  it('excludes completed, unchecked and unmatched rows', () => {
    const row = { selected: true } as CoverRow
    const group = { key: 'a', artist: 'Demo', album: 'Test', status: 'exact' as const, candidate: album,
      tracks: [row, { ...row, selected: false }, { ...row, done: true }] }
    expect(selection([group, { ...group, candidate: undefined }])).toEqual([{ album, tracks: [row] }])
  })
})

describe('verified backups', () => {
  it('does not start replacing originals if a later backup has the wrong bytes', async () => {
    const file = (name: string) => new File(['ok'], name)
    const rows = ['one.wav', 'two.wav'].map(name => ({ path: name, file: file(name), selected: true, title: name, hasCover: false }))
    const closed = vi.fn()
    const folder = {
      getFileHandle: async (name: string, opts?: { create: boolean }) => {
        if (!opts?.create) throw new DOMException('missing', 'NotFoundError')
        return {
          createWritable: async () => ({ write: vi.fn(), close: closed }),
          getFile: async () => name === 'one.wav' ? file(name) : new File(['xx'], name),
        }
      },
    }
    const directory = { getDirectoryHandle: async () => folder, getFileHandle: vi.fn() }
    await expect(saveCovers(directory as unknown as FileSystemDirectoryHandle, [{ album, tracks: rows }],
      signal, vi.fn(), vi.fn())).rejects.toThrow('所有原文件均未替换')
    expect(closed).toHaveBeenCalledTimes(2)
    expect(directory.getFileHandle).not.toHaveBeenCalled()
  })

  it('aborts a staged write when the original changed even if size and timestamp match', async () => {
    const original = new File(['a'], 'song.wav', { lastModified: 1 })
    const changed = new File(['b'], 'song.wav', { lastModified: 1 })
    const stream = { write: vi.fn(), close: vi.fn(), abort: vi.fn().mockResolvedValue(undefined) }
    const dir = { getFileHandle: async () => ({ createWritable: async () => stream, getFile: async () => changed }) }
    await expect(replaceTrack(dir as unknown as FileSystemDirectoryHandle, original, original, new Blob(['updated']), signal))
      .rejects.toThrow('原文件已变动')
    expect(stream.abort).toHaveBeenCalledOnce()
    expect(stream.close).not.toHaveBeenCalled()
  })
})

describe('library selections', () => {
  afterEach(() => vi.restoreAllMocks())

  // Only named entries can be read. The mock has no iterator, so an accidental
  // whole-directory rescan fails rather than silently including other songs.
  const tracks = ['Disc 1/song.wav', 'Disc 2/Live/song.wav'].map(path => ({ path } as LocalTrack))
  function library(corruptSecond = false) {
    const files = new Map(tracks.map(({ path }) => [path, new File([path], 'song.wav', { lastModified: 1 })]))
    const writes: string[] = []
    function dir(prefix: string): FileSystemDirectoryHandle {
      return {
        name: prefix.split('/').at(-2),
        getDirectoryHandle: async (name: string, options?: FileSystemGetDirectoryOptions) => {
          const next = prefix + name + '/'
          expect(!!options?.create).toBe(next.startsWith('LyricFinder-备份-'))
          return dir(next)
        },
        getFileHandle: async (name: string, options?: FileSystemGetFileOptions) => {
          const path = prefix + name
          if (!options?.create && !files.has(path)) throw new DOMException('missing', 'NotFoundError')
          return {
            getFile: async () => files.get(path),
            createWritable: async () => {
              let copy: Blob
              return {
                write: async (blob: Blob) => { copy = blob },
                close: async () => {
                  writes.push(path)
                  files.set(path, new File([corruptSecond && writes.length === 2 ? 'bad' : copy], name))
                },
                abort: vi.fn(),
              }
            },
          }
        },
      } as unknown as FileSystemDirectoryHandle
    }
    return { root: dir(''), files, writes }
  }

  it('only scans selected paths, keeps same-name files distinct and backs up the whole selection first', async () => {
    const { root, files, writes } = library()
    const read = vi.spyOn(cover, 'readTrack').mockImplementation(async file => ({
      file, title: 'song', album: 'Test', albumArtist: 'Demo', artist: 'Demo', hasCover: false,
      artwork: undefined, outputName: 'copy.wav',
    }))
    const search = vi.spyOn(cover, 'searchAlbums').mockResolvedValue([{ ...album, cover_img: 'https://p1.music.126.net/art.jpg' }])
    vi.spyOn(cover, 'albumArtwork').mockResolvedValue({ ...album, width: 1, height: 1, blob: new Blob() })
    vi.spyOn(cover, 'writeArtwork').mockImplementation(async file => new Blob([file, ' + art']))
    const result = await scanCovers(root, true, signal, vi.fn(), [...tracks, tracks[0]])
    expect(read).toHaveBeenCalledTimes(2)
    expect(search).toHaveBeenCalledExactlyOnceWith('Test Demo', signal)
    expect(result.groups).toHaveLength(1)
    expect(result.groups[0].tracks.map(row => row.path)).toEqual(tracks.map(t => t.path))
    expect(writes).toEqual([])
    const backup = vi.fn()
    expect(await saveCovers(root, selection(result.groups), signal, vi.fn(), backup)).toEqual({ written: 2, failed: 0 })
    const prefix = backup.mock.calls[0][0] + '/'
    expect(writes).toEqual([...tracks.map(t => prefix + t.path), ...tracks.map(t => t.path)])
    for (const { path } of tracks) {
      expect(await files.get(prefix + path)!.text()).toBe(path)
      expect(await files.get(path)!.text()).toBe(path + ' + art')
    }
  })

  it('leaves both source folders untouched if a nested backup fails verification', async () => {
    const { root, files, writes } = library(true)
    const selected = tracks.map(({ path }) => ({
      album, tracks: [{ path, file: files.get(path)!, selected: true, title: 'song', hasCover: false }],
    }))
    await expect(saveCovers(root, selected, signal, vi.fn(), vi.fn())).rejects.toThrow('Disc 2/Live/song.wav')
    expect(writes).toHaveLength(2)
    expect(writes.every(path => path.startsWith('LyricFinder-备份-'))).toBe(true)
  })
})
