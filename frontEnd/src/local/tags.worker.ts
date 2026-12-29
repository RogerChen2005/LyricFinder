import { TagLib, type AudioFile } from 'taglib-wasm'
import wasmUrl from 'taglib-wasm/taglib-web.wasm?url'
import type { TagPatch, TagValues } from './tags'

function values(file: AudioFile): TagValues {
  const tag = file.tag()
  return {
    title: tag.title, artist: tag.artist, album: tag.album, genre: tag.genre,
    albumArtist: file.getProperty('albumArtist')?.join(' / ') || '',
    year: tag.year ? String(tag.year) : '',
  }
}

function sound(file: AudioFile) {
  const props = file.audioProperties()
  if (!props?.sampleRate || !props.channels) throw new Error('无法读取音频参数')
  return [file.getFormat(), props.codec, props.channels, props.sampleRate, props.durationMs, props.bitsPerSample]
}

// No file system handles enter this worker. A candidate remains in memory until
// it has been reopened and checked, independent of the in-memory tag view.
export async function processTags(lib: TagLib, input: File, patch?: TagPatch) {
  const file = await lib.open(input, { partial: false })
  try {
    const ext = input.name.split('.').pop()?.toUpperCase()
    if (!file.isValid() || !['MP3', 'FLAC', 'MP4', 'WAV', 'OGG', 'OPUS'].includes(file.getFormat()) ||
      file.getFormat() !== (ext === 'M4A' ? 'MP4' : ext)) throw new Error('文件格式不符')
    const audio = sound(file)
    const before = values(file)
    if (!patch) return { before }
    const properties = file.properties()
    const pictures = file.getPictures()
    const checksum = ['MP3', 'MP4', 'FLAC'].includes(file.getFormat()) ? await file.mediaChecksum() : undefined
    const { year, ...text } = patch
    file.setProperties(text, { strict: true })
    if (year !== undefined) {
      // Keep the original month/day if this release date has finer precision.
      const date = file.tag().date || ''
      file.tag().setDate(year && /^\d{4}/.test(date) ? year + date.slice(4) : year)
    }
    file.save()
    const data = file.getFileBuffer()
    const check = await lib.open({ name: input.name, data }, { partial: false })
    try {
      if (JSON.stringify(sound(check)) !== JSON.stringify(audio)) throw new Error('音频参数已变动')
      if (checksum?.source === 'audio-payload' && (await check.mediaChecksum()).hex !== checksum.hex) {
        throw new Error('音频内容已变动')
      }
      const result = values(check)
      const expected = { ...before, ...patch }
      for (const key of Object.keys(expected) as (keyof TagValues)[]) {
        if (result[key] !== expected[key]) throw new Error('新标签校验失败')
      }
      const after = check.properties()
      for (const [key, original] of Object.entries(properties)) {
        if (Object.prototype.hasOwnProperty.call(text, key) || (year !== undefined && /^(date|year)$/i.test(key))) continue
        if (JSON.stringify(original) !== JSON.stringify(after[key])) throw new Error('其他标签已变动')
      }
      const saved = check.getPictures()
      if (saved.length !== pictures.length || !pictures.every((image, index) => {
        const other = saved[index]
        return image.type === other.type && image.mimeType === other.mimeType && image.description === other.description &&
          image.data.length === other.data.length && image.data.every((byte, i) => byte === other.data[i])
      })) throw new Error('内嵌封面已变动')
      return { before, output: new Blob([data], { type: input.type }) }
    } finally {
      check.dispose()
    }
  } finally {
    file.dispose()
  }
}

if (typeof self !== 'undefined' && typeof document === 'undefined') {
  const library = TagLib.initialize({ wasmUrl })
  self.onmessage = async ({ data }: MessageEvent<{ file: File; patch?: TagPatch }>) => {
    try {
      self.postMessage(await processTags(await library, data.file, data.patch))
    } catch {
      self.postMessage(null)
    }
  }
}
