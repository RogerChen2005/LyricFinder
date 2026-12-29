import type { LocalTrack } from './types'

export const formats = {
  m3u8: { label: '播放列表', mime: 'audio/x-mpegurl' },
  csv: { label: '曲目清单', mime: 'text/csv' },
  json: { label: '元数据', mime: 'application/json' },
} as const
export type ExportFormat = keyof typeof formats

function playlistEntry(track: LocalTrack) {
  const { path } = track
  // A line break could turn a local filename into a second playlist entry.
  if (/[\\\x00-\x1f\x85\u2028\u2029]/.test(path) || /^[a-z]:/i.test(path)
    || path.split('/').some(part => !part || part === '.' || part === '..')) {
    throw new Error('文件路径无法安全写入播放列表，请检查文件名或改用 CSV、JSON 导出。')
  }
  const seconds = track.duration > 0 && Number.isFinite(track.duration) ? Math.max(1, Math.round(track.duration)) : -1
  const label = [track.artist, track.title].filter(Boolean).join(' - ').replace(/[\x00-\x1f\x85\u2028\u2029]+/g, ' ')
  // Keep Unicode and spaces literal for local players. The prefix disambiguates
  // filenames starting with '#' from M3U directives.
  return `#EXTINF:${seconds},${label}\n./${path}\n`
}

function csvField(value: string | number | undefined) {
  let text = String(value ?? '')
  // CSV quotes alone do not stop spreadsheets from evaluating tags as formulas.
  if (/^[\s\p{C}]*[=+@-]/u.test(text.normalize('NFKC')) || /^[\t\r\n]/.test(text)) text = "'" + text
  return '"' + text.replace(/"/g, '""') + '"'
}

function csvRow(track: LocalTrack) {
  return [
    track.path, track.title, track.artist, track.album, track.albumArtist, track.genre,
    track.year, track.disc, track.track, track.format, track.duration, track.size,
    track.bitrate, track.sampleRate, track.bitsPerSample, track.hasCover ? '是' : '否',
    track.hasLyrics ? '是' : '否', track.coverPath, track.lyricPath,
  ].map(csvField).join(',')
}

// Explicitly select public metadata. Never export database keys, handles, or
// listening history even if the library model grows new fields.
function metadata(t: LocalTrack) {
  return {
    path: t.path, title: t.title, artist: t.artist, album: t.album, albumArtist: t.albumArtist,
    genre: t.genre, year: t.year, disc: t.disc, track: t.track, format: t.format,
    duration: t.duration, size: t.size, modified: t.modified, bitrate: t.bitrate,
    sampleRate: t.sampleRate, bitsPerSample: t.bitsPerSample,
    hasCover: t.hasCover, hasLyrics: t.hasLyrics, embeddedCover: t.embeddedCover,
    embeddedLyrics: t.embeddedLyrics, coverPath: t.coverPath, lyricPath: t.lyricPath,
  }
}

export function exportText(format: ExportFormat, name: string, tracks: LocalTrack[]) {
  if (format === 'm3u8') return '#EXTM3U\n' + tracks.map(playlistEntry).join('')
  if (format === 'json') return JSON.stringify({ version: 1, name, tracks: tracks.map(metadata) }, null, 2) + '\n'
  const header = '相对路径,歌名,歌手,专辑,专辑歌手,流派,年份,碟号,曲序,格式,时长 (秒),大小 (字节),码率 (bps),采样率 (Hz),位深 (bit),有封面,有歌词,封面路径,歌词路径'
  return '\uFEFF' + [header, ...tracks.map(csvRow)].join('\r\n') + '\r\n'
}

export function exportName(format: ExportFormat, name: string) {
  const stem = Array.from(name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().replace(/^\.+/, '')).slice(0, 50).join('')
  return `${stem || 'LyricFinder'}-${formats[format].label}.${format}`
}
