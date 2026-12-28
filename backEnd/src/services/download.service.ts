import { randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import axios from 'axios'
import { song_download_url_v1, type SoundQualityType } from '../lib/netease'
import { File, Picture, ByteVector, PictureType } from 'node-taglib-sharp'
import { ApiError } from '../session'
import type { Account } from '../lib/personal'
import { getSong } from './song.service'
import type { SongRef } from '../types'

const maxBytes = 256 * 1024 * 1024

function mediaUrl(value: string) {
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port ||
      !/\.music\.(126\.net|163\.com)$/.test(url.hostname)) {
    throw new ApiError(502, '不支持的媒体来源')
  }
  url.protocol = 'https:'
  return url.href
}

async function getCover(url: string) {
  const { data } = await axios.get<Buffer>(mediaUrl(url), {
    responseType: 'arraybuffer', timeout: 8_000, maxRedirects: 0, maxContentLength: 8 * 1024 * 1024,
  })
  const picture = Picture.fromData(ByteVector.fromByteArray(data))
  picture.type = PictureType.FrontCover
  return picture
}

async function writeTags(path: string, song: SongRef) {
  const cover = song.album.cover ? await getCover(song.album.cover).catch(() => undefined) : undefined
  const track = File.createFromPath(path)
  try {
    if (cover) track.tag.pictures = [cover]
    track.tag.title = song.title
    track.tag.album = song.album.name
    track.tag.performers = song.artists.map(a => a.name)
    track.save()
  } finally {
    track.dispose()
  }
}

interface Ticket {
  file: string
  filename: string
  size: number
  userId?: number
  dispose: () => Promise<void>
}

// A file name is a display label. Only random, short-lived, single-use tickets
// refer to files, and paths are completely server-generated.
export class Downloads {
  private readonly tickets = new Map<string, Ticket>()
  private active = 0

  async prepare(id: number, options: { level?: `${SoundQualityType}`; mode: number }, audioCookie: string, user?: Account) {
    if (this.active >= 8 || this.tickets.size >= 40) throw new ApiError(429, '下载任务已满')
    this.active++
    try {
      const { body } = await song_download_url_v1({ id, level: (options.level ?? 'exhigh') as SoundQualityType, cookie: audioCookie })
      const item = body.data as { url?: string; type?: string } | undefined
      if (body.code !== 200 || !item?.url) throw new ApiError(403, '该歌曲没有下载权限')
      const url = mediaUrl(item.url)
      const ext = item.type?.toLowerCase()
      if (!ext || !['mp3', 'flac', 'm4a', 'wav', 'aac', 'ogg'].includes(ext)) {
        throw new ApiError(502, '暂不支持该文件格式')
      }
      const song = await getSong(id, user?.cookie ?? '')
      const parts = [song.artists.map(a => a.name).join(', '), song.title]
      if (options.mode) parts.reverse()
      const title = parts.join(' - ').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
      // Common filesystems limit each name to 255 bytes, not UTF-16 units.
      let filename = ''
      let remaining = 255 - ext.length - 1
      for (const char of Buffer.from(title).toString('utf8')) {
        remaining -= Buffer.byteLength(char)
        if (remaining < 0) break
        filename += char
      }
      filename += '.' + ext
      const dir = await mkdtemp(join(tmpdir(), 'lyricfinder-'))
      const file = join(dir, 'track.' + ext)
      const cleanup = () => rm(dir, { recursive: true, force: true })
      try {
        const response = await axios.get(url, {
          timeout: 30_000, signal: AbortSignal.timeout(120_000), maxRedirects: 0, responseType: 'stream',
        })
        let bytes = 0
        const limiter = new Transform({
          transform(chunk, _, next) {
            bytes += chunk.length
            next(bytes > maxBytes ? new ApiError(413, '文件过大') : null, chunk)
          },
        })
        await pipeline(response.data, limiter, createWriteStream(file, { flags: 'wx' }))
        if (!bytes) throw new ApiError(502, '空文件')
        await writeTags(file, song)
        const size = (await stat(file)).size
        const fileId = randomUUID()
        const timer = setTimeout(() => {
          this.tickets.delete(fileId)
          void cleanup().catch(() => {})
        }, 5 * 60_000)
        timer.unref()
        this.tickets.set(fileId, { file, filename, size, userId: user?.userId, dispose() { clearTimeout(timer); return cleanup() } })
        return { filename, fileId }
      } catch (error) {
        await cleanup()
        throw error
      }
    } finally {
      this.active--
    }
  }

  take(fileId: string, userId?: number) {
    const ticket = this.tickets.get(fileId)
    if (!ticket || ticket.userId !== userId) throw new ApiError(404, '文件不存在或已过期')
    this.tickets.delete(fileId)
    const stream = createReadStream(ticket.file)
    stream.once('close', () => { void ticket.dispose().catch(() => {}) })
    return { stream, filename: ticket.filename, size: ticket.size }
  }

  async close() {
    await Promise.allSettled(Array.from(this.tickets.values(), ticket => ticket.dispose()))
    this.tickets.clear()
  }
}
