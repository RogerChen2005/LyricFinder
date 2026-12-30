import { expect, it } from 'vitest'
import { exportName, exportText } from '../src/local/library-export'
import type { LocalTrack } from '../src/local/types'

const track: LocalTrack = {
  key: 'internal-id', rootId: 'folder-id', path: '碟 2/合奏 🎧.flac',
  title: '合奏', artist: '小组', album: '录音', duration: 72.64, size: 32768,
  modified: 100, format: 'FLAC', hasCover: true, hasLyrics: true,
  track: 4, disc: 2, sampleRate: 48000, bitsPerSample: 24, bitrate: 900000,
  lyricPath: '碟 2/合奏 🎧.lrc', coverPath: '碟 2/cover.jpg',
}

it('keeps selection order and literal relative paths, including spaces, Unicode and #', () => {
  const second = { ...track, path: '#录音/合奏 🎧.flac', duration: 0, title: '样本\r\n#EXTINF:9,other', artist: '' }
  const output = exportText('m3u8', '音乐', [track, second])
  expect(output).toBe([
    '#EXTM3U', '#EXTINF:73,小组 - 合奏', './碟 2/合奏 🎧.flac',
    '#EXTINF:-1,样本 #EXTINF:9,other', './#录音/合奏 🎧.flac', '',
  ].join('\n'))
  expect(second.title).toContain('\r\n')
})

it.each(['../a.wav', '/root/a.wav', 'C:/a.wav', '..\\a.wav', 'folder/a\nb.wav', 'https://example.org/file.wav'])(
  'rejects unsafe M3U8 paths: %s', path => {
    expect(() => exportText('m3u8', '音乐', [{ ...track, path }])).toThrow('文件路径')
  },
)

it('exports CSV as Excel-friendly UTF-8 and quotes tags and paths', () => {
  const csv = exportText('csv', '音乐', [{ ...track, title: '合奏, "Live"' }])
  expect(csv.startsWith('\uFEFF相对路径,歌名,歌手')).toBe(true)
  expect(csv).toContain('\r\n"碟 2/合奏 🎧.flac","合奏, ""Live""","小组","录音"')
  expect(csv).toContain('"72.64","32768","900000","48000","24","是","是"')
  expect(csv.endsWith('"碟 2/合奏 🎧.lrc"\r\n')).toBe(true)
})

it.each(['=2+2', '\t@cmd', '  -2', '+1', '＝2', '\u200B=cmd', '@foo'])(
  'guards CSV formulas in imported tags and filenames: %s', value => {
    const csv = exportText('csv', '音乐', [{ ...track, title: value, path: value + '.flac' }])
    expect(csv).toContain(`"'${value}.flac","'${value}"`)
  },
)

it('preserves original metadata without database keys, handles or listening state in JSON', () => {
  const row = { ...track, title: '=2+2', source: 'private', added: 200, history: [1, 2] }
  const data = JSON.parse(exportText('json', '音乐', [row]))
  expect(data).toMatchObject({
    name: '音乐', version: 1, tracks: [{ title: '=2+2', duration: 72.64, sampleRate: 48000, lyricPath: track.lyricPath }],
  })
  for (const key of ['key', 'rootId', 'source', 'added', 'history']) expect(data.tracks[0]).not.toHaveProperty(key)
})

it('suggests safe names for downloaded files', () => {
  expect(exportName('m3u8', '音乐')).toBe('音乐-播放列表.m3u8')
  expect(exportName('csv', '  .. ')).toBe('LyricFinder-曲目清单.csv')
  const filename = exportName('json', '../a:b?' + '🎧'.repeat(90))
  expect(filename).not.toMatch(/[/:?]/)
  expect(filename.endsWith('.json')).toBe(true)
  expect(new TextEncoder().encode(filename).length).toBeLessThan(255)
})
