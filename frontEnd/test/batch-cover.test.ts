import { describe, expect, it, vi } from 'vitest'
import { matchAlbum, saveCovers, selection, type CoverRow } from '../src/tools/batch-cover'
import { replaceTrack } from '../src/tools/cover-backup'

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
    const rows = ['one.wav', 'two.wav'].map(name => ({ file: file(name), selected: true, title: name, hasCover: false }))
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
