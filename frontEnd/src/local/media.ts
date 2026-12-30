import { parseBlob, TimestampFormat, type ILyricsTag, type IPicture } from 'music-metadata'

const maxArtwork = 16 * 1024 * 1024
const maxLyrics = 2 * 1024 * 1024

function cover(pictures?: IPicture[]) {
  const images = pictures?.filter(p => p.data.length && p.data.length <= maxArtwork &&
    /^image\/(?:png|jpe?g|webp|gif)$/i.test(p.format))
  return images?.find(p => /front/i.test(p.type ?? '')) ?? images?.[0]
}

function positive(value?: number | null) {
  return value && Number.isFinite(value) && value > 0 ? value : undefined
}

function hasText(tag: ILyricsTag) {
  return tag.text?.trim() || tag.syncText?.some(line => line.text.trim())
}

// Do not retain full File snapshots, tag objects, or artwork in the library index.
export async function readTags(file: File) {
  const { common, format } = await parseBlob(file, { mkvUseIndex: true })
  if (format.hasAudio === false || (!format.codec && !format.sampleRate)) throw new Error('无法识别音频')
  const stem = file.name.slice(0, file.name.lastIndexOf('.'))
  const parts = !common.title && !common.artist ? /^(.+?)\s+-\s+(.+)$/.exec(stem) : null
  return {
    title: common.title?.trim() || parts?.[2].trim() || stem,
    artist: common.artist?.trim() || common.artists?.join(' / ') || parts?.[1].trim() || '',
    album: common.album?.trim() || '',
    albumArtist: common.albumartist?.trim(),
    genre: common.genre?.join(' / '),
    track: positive(common.track.no),
    disc: positive(common.disk.no),
    year: positive(common.year),
    duration: positive(format.duration) ?? 0,
    bitrate: positive(format.bitrate),
    sampleRate: positive(format.sampleRate),
    bitsPerSample: positive(format.bitsPerSample),
    format: file.name.slice(stem.length + 1).toUpperCase(),
    embeddedCover: !!cover(common.picture),
    embeddedLyrics: !!common.lyrics?.some(hasText),
  }
}

export async function embeddedArtwork(file: File) {
  const picture = cover((await parseBlob(file, { mkvUseIndex: true })).common.picture)
  if (picture) return new Blob([new Uint8Array(picture.data)], { type: picture.format })
}

export function externalArtwork(file: File) {
  if (!file.size || file.size > maxArtwork) return
  const ext = file.name.split('.').pop()?.toLowerCase()
  if (ext && /^(?:png|jpe?g|webp|gif)$/.test(ext)) {
    return file.slice(0, file.size, 'image/' + (ext === 'jpg' ? 'jpeg' : ext))
  }
}

export async function externalLyrics(file: File) {
  if (!file.size || file.size > maxLyrics) return
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('gb18030').decode(bytes)
  }
}

export async function embeddedLyrics(file: File) {
  const { common } = await parseBlob(file, { skipCovers: true, mkvUseIndex: true })
  const tags = common.lyrics?.filter(hasText)
  const timed = tags?.find(tag => tag.timeStampFormat === TimestampFormat.milliseconds && tag.syncText?.length)
  if (timed) {
    return timed.syncText.map(({ text, timestamp }) => {
      if (timestamp == null) return text
      const seconds = (timestamp % 60000 / 1000).toFixed(3).padStart(6, '0')
      return `[${Math.floor(timestamp / 60000)}:${seconds}]${text}`
    }).join('\n')
  }
  const tag = tags?.[0]
  return tag?.text || tag?.syncText?.map(line => line.text).join('\n')
}
