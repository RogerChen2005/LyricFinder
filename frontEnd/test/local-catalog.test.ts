import { expect, it } from 'vitest'
import { collections, orderTracks, shuffled } from '../src/local/catalog'
import { filterTracks, initialCriteria, type Rule } from '../src/local/filters'
import { duplicateGroups, identicalFiles } from '../src/local/duplicates'
import { matchFolder, temporaryFiles } from '../src/local/sources'
import type { LocalTrack } from '../src/local/types'

const track: LocalTrack = {
  key: 'a/Disc 1/10.flac', rootId: 'a', path: 'Disc 1/10.flac',
  title: 'Ｄｅｍｏ', artist: '北方', album: '选集', albumArtist: '北方', year: 2024, track: 10, genre: 'Acoustic',
  duration: 210, size: 1048576, modified: 100, format: 'FLAC', hasLyrics: true, lyricPath: 'Disc 1/10.lrc',
  hasCover: false, sampleRate: 48000, bitrate: 823920, bitsPerSample: 24,
}
const other = { ...track, title: '短歌', key: 'b/2.mp3', rootId: 'b', path: '2.mp3', format: 'MP3',
  albumArtist: '南方', year: undefined, hasCover: true, duration: 40, track: 2 }
const facts = { favorites: new Set([track.key]), history: { [track.key]: { count: 2, last: 1 } } }
const rows = [track, other]

it('combines local search and exact quick filters with numeric, tag and text rules', () => {
  const rules: Rule[] = [
    { field: 'duration', op: 'gt', value: '180' }, { field: 'albumArtist', op: 'eq', value: '北方' },
    { field: 'hasCover', op: 'no', value: '' }, { field: 'lyricPath', op: 'yes', value: '' },
    { field: 'favorite', op: 'yes', value: '' }, { field: 'genre', op: 'contains', value: 'cOuS' },
    { field: 'size', op: 'eq', value: '1' }, { field: 'bitrate', op: 'gte', value: '824' },
    { field: 'sampleRate', op: 'gte', value: '48000' }, { field: 'count', op: 'lte', value: '2' },
    { field: 'days', op: 'eq', value: '1' },
  ]
  expect(filterTracks(rows, 'Demo  北方 disc', { root: 'a', format: 'FLAC', tag: 'noCover', any: false, rules },
    facts, 86400001)).toEqual([track])
  expect(filterTracks(rows, '', { ...initialCriteria(), tag: 'unplayed' }, facts)).toEqual([other])
  expect(filterTracks(rows, '', { ...initialCriteria(), tag: 'favorite' }, facts)).toEqual([track])
  expect(filterTracks(rows, '选集', { ...initialCriteria(), root: 'b', format: 'FLAC' }, facts)).toEqual([])
})

it('distinguishes missing metadata from zero, ignores incomplete rules and supports OR', () => {
  const rules: Rule[] = [{ field: 'year', op: 'lt', value: '2025' }, { field: 'title', op: 'contains', value: '' }]
  const criteria = { ...initialCriteria(), rules }
  expect(filterTracks(rows, '', criteria, facts)).toEqual([track])
  rules.push({ field: 'year', op: 'empty', value: '' })
  expect(filterTracks(rows, '', criteria, facts)).toEqual([])
  expect(filterTracks(rows, '', { ...criteria, any: true }, facts)).toEqual(rows)
  expect(filterTracks(rows, '', { ...initialCriteria(), rules: [{ field: 'count', op: 'eq', value: '0' }] }, facts)).toEqual([other])
})

it('keeps different album artists separate and respects disc and track ordering', () => {
  expect(collections(rows, 'album')).toHaveLength(2)
  expect(collections(rows, 'artist')).toHaveLength(1)
  const second = { ...other, albumArtist: track.albumArtist }
  const last = { ...second, disc: 2, track: 1 }
  expect(orderTracks([track, last, second], 'album', {})).toEqual([second, track, last])
  expect(orderTracks([other, track], 'last', facts.history)).toEqual(rows)
  expect(new Set(shuffled(rows))).toEqual(new Set(rows))
  expect(rows[0]).toBe(track)
})

it('distinguishes potential duplicates from a complete byte match, with cancellation', async () => {
  const copy = { ...other, title: 'demo' }
  expect(duplicateGroups([track, copy], 'title')).toEqual([[track, copy]])
  expect(duplicateGroups([track, copy], 'filename')).toHaveLength(0)
  expect(duplicateGroups(rows, 'size')).toEqual([rows])
  const controller = new AbortController()
  const bytes = new Uint8Array(1024 * 1024 + 1)
  const a = new Blob([bytes])
  expect(await identicalFiles(a, new Blob([bytes]), controller.signal)).toBe(true)
  bytes[bytes.length - 1] = 1
  expect(await identicalFiles(a, new Blob([bytes]), controller.signal)).toBe(false)
  controller.abort()
  await expect(identicalFiles(a, a, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
})

it('deduplicates handles by identity, rejects nested roots and preserves same-named siblings', async () => {
  const mock = (same: boolean, child: string[] | null) => ({
    name: 'Audio', isSameEntry: async () => same, resolve: async () => child,
  } as unknown as FileSystemDirectoryHandle)
  const roots = [{ source: mock(true, null), id: '1' }]
  expect(await matchFolder(mock(true, null), roots)).toBe('1')
  expect(await matchFolder(mock(false, null), roots)).toBeUndefined()
  await expect(matchFolder(mock(false, ['Music']), roots)).rejects.toThrow('重叠')
  const files = ['A', 'B'].map(dir => Object.defineProperty(new File([], 'one.flac'), 'webkitRelativePath', { value: 'Music/' + dir + '/one.flac' }))
  const selection = temporaryFiles(files)
  expect(selection.name).toBe('Music')
  expect([...selection.source.keys()]).toEqual(['A/one.flac', 'B/one.flac'])
})
