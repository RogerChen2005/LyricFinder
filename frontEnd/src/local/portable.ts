/// <reference lib="dom.asynciterable" />
import { runBatch } from '@/services/files'
import type { LibraryRoot, LocalTrack } from './types'

export const CACHE_DIR = '.lf_cache'
const marker = 'lyricfinder.owner'
const index = 'index.json'
const playlists = 'playlists.json'
const thumbs = 'thumbs'
const MiB = 1024 * 1024
const maxBytes = 64 * MiB
const maxTracks = 150000
const conflict = '已存在无法识别的 .lf_cache，请先检查文件夹。为保护原文件，未修改此目录。'
const invalid = '本地缓存索引损坏或版本不兼容，请重新扫描并重建缓存。'
type Folder = FileSystemDirectoryHandle
type Cache = { dir: Folder; owner: string }

async function optional<T>(request: Promise<T>) {
  try {
    return await request
  } catch (error) {
    if (error instanceof Error && error.name === 'NotFoundError') return undefined
    throw error
  }
}

async function getFile(dir: Folder, name: string) {
  const handle = await optional(dir.getFileHandle(name))
  return handle?.getFile()
}

async function saveFile(dir: Folder, name: string, contents: Blob | string) {
  const file = await dir.getFileHandle(name, { create: true })
  const stream = await file.createWritable()
  try {
    await stream.write(contents)
    await stream.close()
  } catch (error) {
    await stream.abort().catch(() => {})
    throw error
  }
}

// A directory name alone is never proof of ownership. The marker survives a
// corrupt index, and its nonce namespaces just the thumbnails created here.
async function locate(source: Folder, create = false): Promise<Cache | undefined> {
  try {
    const dir = await optional(source.getDirectoryHandle(CACHE_DIR))
    if (dir) {
      const file = await getFile(dir, marker)
      const owner = file && file.size <= 128 && /^LyricFinder:1:([0-9a-f]{32})$/.exec(await file.text())?.[1]
      if (!owner) throw new Error(conflict)
      return { dir, owner }
    }
    if (!create) return
    const target = await source.getDirectoryHandle(CACHE_DIR, { create: true })
    // Another tab might have created the folder between the two lookups.
    for await (const _ of target.values()) throw new Error(conflict)
    const owner = crypto.randomUUID().replace(/-/g, '')
    await saveFile(target, marker, 'LyricFinder:1:' + owner)
    return { dir: target, owner }
  } catch (error) {
    if (error instanceof Error && error.name === 'TypeMismatchError') throw new Error(conflict)
    throw error
  }
}

export async function portableDirectory(source: Folder) {
  return (await locate(source))?.dir
}

function assert(condition: unknown): asserts condition {
  if (!condition) throw new Error(invalid)
}

function record(value: unknown): asserts value is Record<string, unknown> {
  assert(value !== null && typeof value === 'object' && !Array.isArray(value))
}

function text(value: unknown) {
  assert(typeof value === 'string' && value.length <= 4096)
  return value
}

function number(value: unknown, integer = false) {
  assert(typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER)
  if (integer) assert(Number.isSafeInteger(value))
  return value
}

function relativePath(value: unknown) {
  const path = text(value)
  assert(!/[\\:\u0000-\u001f]/.test(path))
  assert(path.split('/').every(part => part && part !== '.' && part !== '..' &&
    part.toLowerCase() !== CACHE_DIR && !part.startsWith('LyricFinder-备份-')))
  return path
}

function companion(value: unknown, path: string, image: boolean) {
  const candidate = relativePath(value)
  const slash = path.lastIndexOf('/') + 1
  assert(candidate.lastIndexOf('/') + 1 === slash && candidate.startsWith(path.slice(0, slash)))
  const stem = (name: string) => name.slice(slash, name.lastIndexOf('.')).normalize().toLowerCase()
  assert(image ? /\.(?:jpe?g|png|webp|gif)$/i.test(candidate) : /\.lrc$/i.test(candidate))
  assert(stem(path) === stem(candidate) || (image && ['cover', 'folder', 'front'].includes(stem(candidate))))
  return candidate
}

// Treat a copied index as untrusted data. Use the same allowlist on export;
// never serialize a root handle, audio bytes, absolute path, or local identity.
function portableTrack(row: unknown): Omit<LocalTrack, 'key' | 'rootId'> {
  record(row)
  const path = relativePath(row.path)
  assert(/\.(?:mp3|flac|m4a|wav|ogg|opus|aac|oga|webm)$/i.test(path))
  const format = path.slice(path.lastIndexOf('.') + 1).toUpperCase()
  assert(row.format === format && typeof row.hasCover === 'boolean' && typeof row.hasLyrics === 'boolean')
  const result: Omit<LocalTrack, 'key' | 'rootId'> = {
    path, format, title: text(row.title), artist: text(row.artist), album: text(row.album),
    duration: number(row.duration), size: number(row.size, true), modified: number(row.modified, true),
    hasCover: row.hasCover, hasLyrics: row.hasLyrics,
  }
  for (const key of ['albumArtist', 'genre'] as const) {
    if (row[key] !== undefined) result[key] = text(row[key])
  }
  for (const key of ['year', 'disc', 'track', 'added', 'coverModified', 'bitsPerSample'] as const) {
    if (row[key] !== undefined) result[key] = number(row[key], true)
  }
  for (const key of ['bitrate', 'sampleRate'] as const) {
    if (row[key] !== undefined) result[key] = number(row[key])
  }
  for (const key of ['embeddedCover', 'embeddedLyrics'] as const) {
    if (row[key] !== undefined) {
      assert(typeof row[key] === 'boolean')
      result[key] = row[key]
    }
  }
  if (row.lyricPath !== undefined) result.lyricPath = companion(row.lyricPath, path, false)
  if (row.coverPath !== undefined) result.coverPath = companion(row.coverPath, path, true)
  assert(!(result.lyricPath || result.embeddedLyrics) || result.hasLyrics)
  assert(!(result.coverPath || result.embeddedCover) || result.hasCover)
  assert(result.coverModified === undefined || result.coverPath)
  assert(result.year === undefined || result.year > 0 && result.year <= 9999)
  return result
}

function unique(paths: Set<string>, path: string) {
  assert(!paths.has(path))
  paths.add(path)
}

export async function readPortable(source: Folder, rootId: string) {
  const dir = await portableDirectory(source)
  if (!dir) return
  const file = await getFile(dir, index)
  if (!file) return
  assert(file.size > 0 && file.size <= maxBytes)
  const bytes = await file.arrayBuffer()
  let data: unknown
  try {
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    throw new Error(invalid)
  }
  record(data)
  assert(data.app === 'LyricFinder' && data.version === 1 &&
    Array.isArray(data.tracks) && data.tracks.length <= maxTracks && data.tracks.length === data.count)
  const paths = new Set<string>()
  const tracks = data.tracks.map((item: unknown): LocalTrack => {
    const track = portableTrack(item)
    unique(paths, track.path)
    return { ...track, rootId, key: rootId + '/' + track.path }
  })
  return { tracks, scannedAt: number(data.scannedAt, true), skipped: number(data.skipped, true) }
}

function serialize(root: LibraryRoot) {
  const tooLarge = '曲库索引过大，请分开添加文件夹。'
  if (root.tracks.length > maxTracks) throw new Error(tooLarge)
  const header = JSON.stringify({
    app: 'LyricFinder', version: 1, count: root.tracks.length,
    scannedAt: number(root.scannedAt, true), skipped: number(root.skipped, true),
  })
  const paths = new Set<string>()
  const chunks: BlobPart[] = []
  let chunk = header.slice(0, -1) + ',"tracks":['
  let length = 0
  const push = () => {
    const part = new Blob([chunk])
    length += part.size
    if (length > maxBytes) throw new Error(tooLarge)
    chunks.push(part)
    chunk = ''
  }
  for (const row of root.tracks) {
    const track = portableTrack(row)
    unique(paths, track.path)
    if (paths.size > 1) chunk += ','
    chunk += JSON.stringify(track)
    if (chunk.length > 256 * 1024) push()
  }
  chunk += ']}'
  push()
  return new Blob(chunks, { type: 'application/json' })
}

async function thumbnailName(owner: string, track: LocalTrack) {
  const fingerprint = [track.path, track.size, track.modified, track.coverPath, track.coverModified]
  const bytes = new TextEncoder().encode(JSON.stringify(fingerprint))
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return owner + '-' + Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('') + '.jpg'
}

async function jpeg(blob: Blob) {
  if (blob.size < 5 || blob.size > MiB) return false
  const start = new Uint8Array(await blob.slice(0, 3).arrayBuffer())
  const end = new Uint8Array(await blob.slice(-2).arrayBuffer())
  return start[0] === 255 && start[1] === 216 && start[2] === 255 && end[0] === 255 && end[1] === 217
}

export async function readThumbnail(source: Folder, track: LocalTrack) {
  const cache = await locate(source)
  if (!cache) return
  const folder = await optional(cache.dir.getDirectoryHandle(thumbs))
  if (!folder) return
  const file = await getFile(folder, await thumbnailName(cache.owner, track))
  if (file && await jpeg(file)) return file.slice(0, file.size, 'image/jpeg')
}

export async function writeThumbnail(source: Folder, track: LocalTrack, blob: Blob) {
  const cache = await locate(source)
  if (!cache || !await getFile(cache.dir, index)) return
  if (!await jpeg(blob)) throw new Error('缩略图不是有效的小尺寸 JPEG 文件。')
  const folder = await cache.dir.getDirectoryHandle(thumbs, { create: true })
  await saveFile(folder, await thumbnailName(cache.owner, track), blob)
}

async function images(cache: Cache) {
  const dir = await optional(cache.dir.getDirectoryHandle(thumbs))
  const files: FileSystemFileHandle[] = []
  if (dir) {
    const own = new RegExp('^' + cache.owner + '-[a-f0-9]{64}\\.jpg$')
    for await (const entry of dir.values()) {
      if (entry.kind === 'file' && own.test(entry.name)) files.push(entry as FileSystemFileHandle)
    }
  }
  return { dir, files }
}

export async function writePortable(root: LibraryRoot, prune = true, create = true) {
  if (root.source instanceof Map) throw new Error('临时导入无法写入文件夹缓存。')
  const contents = serialize(root)
  const cache = await locate(root.source, create)
  if (!cache) throw new Error('缓存目录已移除，请重新开启随库缓存。')
  await saveFile(cache.dir, index, contents)
  if (!prune) return
  // The atomic index commit above must succeed before pruning old images.
  const { dir, files } = await images(cache)
  if (!dir || !files.length) return
  const keep = new Set<string>()
  await runBatch(root.tracks, async track => {
    if (track.hasCover) keep.add(await thumbnailName(cache.owner, track))
  })
  for (const file of files) if (!keep.has(file.name)) await optional(dir.removeEntry(file.name))
}

async function ownedPlaylists(dir: Folder) {
  const file = await getFile(dir, playlists)
  if (!file || file.size > 16 * MiB) return
  try {
    const data = JSON.parse(await file.text())
    if (data?.app === 'LyricFinder' && data.version === 1 && Array.isArray(data.lists)) return file
  } catch {
    // Invalid or foreign playlists are never removed by cache management.
  }
}

export async function cacheSize(source: Folder) {
  const cache = await locate(source)
  if (!cache) return 0
  let total = (await getFile(cache.dir, index))?.size ?? 0
  total += (await ownedPlaylists(cache.dir))?.size ?? 0
  const { files } = await images(cache)
  await runBatch(files, async handle => {
    const file = await optional(handle.getFile())
    total += file?.size ?? 0
  })
  return total
}

async function empty(dir: Folder) {
  for await (const _ of dir.values()) return false
  return true
}

export async function clearPortable(source: Folder) {
  const cache = await locate(source)
  if (!cache) return
  const { dir, files } = await images(cache)
  if (dir) {
    for (const file of files) await optional(dir.removeEntry(file.name))
    if (await empty(dir)) await optional(cache.dir.removeEntry(thumbs))
  }
  if (await ownedPlaylists(cache.dir)) await optional(cache.dir.removeEntry(playlists))
  if (await getFile(cache.dir, index)) await optional(cache.dir.removeEntry(index))
  // Leave unrelated entries intact; never use recursive deletion.
  for await (const entry of cache.dir.values()) if (entry.name !== marker) return
  await optional(cache.dir.removeEntry(marker))
  await optional(source.removeEntry(CACHE_DIR))
}
