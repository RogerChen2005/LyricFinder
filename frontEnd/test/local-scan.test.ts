import { expect, it, vi } from 'vitest'
import { readLocalArtwork, readLocalFile, readLocalLyrics, refreshWritten, scanLibrary } from '../src/local/scan'
import { parseLyrics } from '../src/utils/lrc'

const signal = new AbortController().signal
const png = Buffer.from('89504e470d0a1a0a', 'hex')

// One second of silence with optional ID3v2.3 frames. Exercise the real browser
// metadata parser, including its millisecond SYLT representation.
function wav(name: string, tagged = false, lastModified = 42) {
  const chunk = (id: string, data: Buffer) => {
    const header = Buffer.alloc(8)
    header.write(id)
    header.writeUInt32LE(data.length, 4)
    return Buffer.concat([header, data, Buffer.alloc(data.length % 2)])
  }
  const frame = (id: string, data: Buffer) => {
    const header = Buffer.alloc(10)
    header.write(id)
    header.writeUInt32BE(data.length, 4)
    return Buffer.concat([header, data])
  }
  const tags = Buffer.concat([
    frame('TIT2', Buffer.from('\0Test')),
    frame('TPE1', Buffer.from('\0Sample')),
    frame('TALB', Buffer.from('\0Collection')),
    frame('TRCK', Buffer.from('\x003/9')),
    frame('APIC', Buffer.concat([Buffer.from('\0image/png\0\x03\0'), png])),
    frame('SYLT', Buffer.from('\0eng\x02\x01\0cue\0\0\0\x01\xf4', 'latin1')),
  ])
  const id3 = Buffer.from([73, 68, 51, 3, 0, 0, 0, 0, tags.length >> 7, tags.length & 127])
  const body = Buffer.concat([
    Buffer.from('WAVE'),
    chunk('fmt ', Buffer.from('01000100401f0000803e000002001000', 'hex')),
    tagged ? chunk('id3 ', Buffer.concat([id3, tags])) : Buffer.alloc(0),
    chunk('data', Buffer.alloc(16000)),
  ])
  return new File([chunk('RIFF', body)], name, { type: 'audio/wav', lastModified })
}

function directory(name: string, ...items: (FileSystemDirectoryHandle | File)[]) {
  const entries = items.map(item => item instanceof File
    ? { kind: 'file', name: item.name, getFile: async () => item }
    : item)
  const get = (key: string) => entries.find(item => item.name === key)
  return {
    name, kind: 'directory', values: async function* () { yield* entries },
    getDirectoryHandle: vi.fn(get), getFileHandle: vi.fn(get),
  } as unknown as FileSystemDirectoryHandle
}

it('scans recursively without writes, ignores backup folders and skips invalid files', async () => {
  const file = wav('Artist - Title.WAV')
  const nested = directory('Album', file, new File(['cover'], 'Folder.JPG'), new File(['hello'], 'Artist - Title.LRC'))
  const source = directory('Music', nested, directory('LyricFinder-备份-2026', file),
    new File(['not audio'], 'oops.wav'), new File(['text'], 'notes.txt'))
  const progress = vi.fn()
  const result = await scanLibrary('root', source, [], signal, progress)
  expect(result).toMatchObject({ reused: 0, skipped: 1, tracks: [{
    title: 'Title', artist: 'Artist', format: 'WAV', key: 'root/Album/Artist - Title.WAV',
    duration: 1, bitsPerSample: 16, sampleRate: 8000, bitrate: 128000,
    hasCover: true, hasLyrics: true, coverPath: 'Album/Folder.JPG',
  }] })
  expect(progress).toHaveBeenLastCalledWith(2, 2)
  const [track] = result.tracks
  expect(await readLocalFile(source, track.path)).toBe(file)
  expect(source.getDirectoryHandle).toHaveBeenCalledWith('Album')
  expect(nested.getFileHandle).toHaveBeenCalledWith(file.name)
  expect(await readLocalLyrics(source, track)).toEqual({ lyric: 'hello' })
  expect((await readLocalArtwork(source, track))?.type).toBe('image/jpeg')
})

it('ignores portable cache directories in handle and file imports, including on a forced rebuild', async () => {
  const file = wav('Demo.wav')
  const nested = directory('Album', file, directory('.lf_cache', file))
  const { tracks } = await scanLibrary('r', directory('Music', nested), [], signal, vi.fn())
  expect(tracks.map(t => t.path)).toEqual(['Album/Demo.wav'])
  const files = new Map([['Album/Demo.wav', file], ['Album/.LF_CACHE/Demo.wav', file]])
  const rebuilt = await scanLibrary('r', files, tracks, signal, vi.fn(), true)
  expect(rebuilt.tracks).toEqual(tracks)
  expect(rebuilt.reused).toBe(0)
})

it('re-reads only changed rows after tool writes, even if file time did not change', async () => {
  const source = new Map([['a/demo.wav', wav('demo.wav')], ['b/demo.wav', wav('demo.wav')]])
  const { tracks } = await scanLibrary('r', source, [], signal, vi.fn())
  source.set('b/demo.wav', wav('demo.wav', true))
  const access = vi.spyOn(source, 'get')
  const updates = await refreshWritten(source, tracks, new Set(['b/demo.wav']), false)
  expect(access).toHaveBeenCalledExactlyOnceWith('b/demo.wav')
  expect(updates.tracks[0]).toBe(tracks[0])
  expect(updates.tracks[1]).toMatchObject({ title: 'Test', embeddedCover: true })
  const lyrics = await refreshWritten(source, updates.tracks, new Set(['a/demo.wav']), true)
  expect(lyrics.tracks[0]).toMatchObject({ lyricPath: 'a/demo.lrc', hasLyrics: true })
  expect(lyrics.tracks[1].lyricPath).toBeUndefined()
  expect(access).toHaveBeenCalledTimes(1)
})

it('updates the thumbnail fingerprint when only the external cover changes', async () => {
  const source = new Map([['demo.wav', wav('demo.wav')], ['cover.jpg', new File(['a'], 'cover.jpg', { lastModified: 3 })]])
  const { tracks } = await scanLibrary('r', source, [], signal, vi.fn())
  expect(tracks[0].coverModified).toBe(3)
  source.set('cover.jpg', new File(['b'], 'cover.jpg', { lastModified: 5 }))
  const refreshed = await scanLibrary('r', source, tracks, signal, vi.fn())
  expect(refreshed.tracks[0].coverModified).toBe(5)
  expect(refreshed.reused).toBe(1)
})

it('reads embedded artwork and synced lyrics on demand and prefers same-name LRC', async () => {
  const source = new Map([['one.wav', wav('one.wav', true)], ['cover.jpg', new File(['fallback'], 'cover.jpg')]])
  const { tracks } = await scanLibrary('root', source, [], signal, vi.fn())
  expect(tracks).toMatchObject([{ title: 'Test', artist: 'Sample', album: 'Collection', track: 3,
    embeddedCover: true, embeddedLyrics: true }])
  const cover = await readLocalArtwork(source, tracks[0])
  expect(Buffer.from(await cover!.arrayBuffer())).toEqual(png)
  expect(parseLyrics(await readLocalLyrics(source, tracks[0])).lines)
    .toEqual([{ timeMs: 500, original: ['cue'], translation: [] }])
  source.set('ONE.LRC', new File([Buffer.from('\ufeff本地', 'utf16le')], 'ONE.LRC'))
  const refreshed = await scanLibrary('root', source, tracks, signal, vi.fn())
  expect(refreshed.reused).toBe(1)
  expect(await readLocalLyrics(source, refreshed.tracks[0])).toEqual({ lyric: '本地' })
  source.delete('ONE.LRC')
  expect((await readLocalLyrics(source, refreshed.tracks[0])).lyric).toContain('cue')
})

it('refreshes changed files and sidecars while keeping duplicate names in separate folders', async () => {
  const source = new Map([['a/1.wav', wav('1.wav')], ['a/1.lrc', new File(['cue'], '1.lrc')],
    ['b/1.wav', wav('1.wav')], ['gone.wav', wav('gone.wav')]])
  const { tracks } = await scanLibrary('m', source, [], signal, vi.fn())
  expect(tracks.map(t => [t.path, t.hasLyrics])).toEqual([['a/1.wav', true], ['b/1.wav', false], ['gone.wav', false]])
  source.delete('a/1.lrc')
  source.delete('gone.wav')
  source.set('b/1.wav', wav('1.wav', true, 100))
  const refreshed = await scanLibrary('m', source, tracks, signal, vi.fn())
  expect(refreshed).toMatchObject({ reused: 1, skipped: 0, tracks: [
    { key: 'm/a/1.wav', hasLyrics: false }, { key: 'm/b/1.wav', title: 'Test', modified: 100 },
  ] })
  expect(tracks[0].hasLyrics).toBe(true)
  await expect(readLocalFile(source, 'gone.wav')).rejects.toMatchObject({ name: 'NotFoundError' })
})

it('keeps the last known metadata while a file is temporarily unreadable', async () => {
  const { tracks } = await scanLibrary('a', directory('Music', wav('one.wav', true)), [], signal, vi.fn())
  const locked = { values: async function* () {
    yield { kind: 'file', name: 'one.wav', getFile: async () => { throw new DOMException('locked', 'NotReadableError') } }
  } }
  const refreshed = await scanLibrary('a', locked as unknown as FileSystemDirectoryHandle, tracks, signal, vi.fn())
  expect(refreshed).toEqual({ tracks, skipped: 1, reused: 0 })
})

it('rejects cancelled and incomplete scans instead of returning a partial replacement index', async () => {
  const controller = new AbortController()
  const files = new Map([['one.wav', wav('one.wav')]])
  await expect(scanLibrary('a', files, [], controller.signal, () => controller.abort()))
    .rejects.toMatchObject({ name: 'AbortError' })
  const denied = new DOMException('denied', 'NotAllowedError')
  const reading = { values: async function* () {
    yield { kind: 'file', name: 'no.wav', getFile: async () => { throw denied } }
  } }
  const listing = { values: async function* () { throw denied } }
  for (const source of [reading, listing]) {
    await expect(scanLibrary('a', source as unknown as FileSystemDirectoryHandle, [], signal, vi.fn())).rejects.toBe(denied)
  }
  expect((await scanLibrary('a', directory('empty'), [], signal, vi.fn())).tracks).toEqual([])
})
