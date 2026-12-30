import { lyricFileName, runBatch } from '@/services/files'
import type { Lyrics } from '@/utils/lrc'
import type { LocalSource, LocalTrack } from './types'
import { embeddedArtwork, embeddedLyrics, externalArtwork, externalLyrics, readTags } from './media'

const audio = /\.(?:mp3|flac|m4a|wav|ogg|opus|aac|oga|webm)$/i
const imageExtensions = ['jpg', 'jpeg', 'png', 'webp', 'gif']
const ignored = /^(?:LyricFinder-备份-|\.lf_cache$)/i

export async function readLocalFile(source: LocalSource, path: string): Promise<File> {
  if (source instanceof Map) {
    const file = source.get(path)
    if (!file) throw new DOMException('文件不存在', 'NotFoundError')
    return file
  }
  const parts = path.split('/')
  const name = parts.pop()!
  let folder = source
  for (const part of parts) folder = await folder.getDirectoryHandle(part)
  return (await folder.getFileHandle(name)).getFile()
}

// Resolve companion files in the same folder, preserving the real on-disk case.
function sidecars(path: string, files: Map<string, string>) {
  const slash = path.lastIndexOf('/') + 1
  const folder = path.slice(0, slash)
  const stem = path.slice(slash, path.lastIndexOf('.')).normalize().toLowerCase()
  const lyricPath = files.get(folder + stem + '.lrc')
  for (const name of [stem, 'cover', 'folder', 'front']) {
    for (const ext of imageExtensions) {
      const coverPath = files.get(folder + name + '.' + ext)
      if (coverPath) return { lyricPath, coverPath }
    }
  }
  return { lyricPath, coverPath: undefined }
}

async function discover(source: LocalSource, signal: AbortSignal) {
  const files = new Map<string, string>()
  const songs: { path: string; item: FileSystemFileHandle | File }[] = []
  function add(path: string, item: FileSystemFileHandle | File) {
    if (audio.test(path)) songs.push({ path, item })
    else if (/\.(?:lrc|png|jpe?g|webp|gif)$/i.test(path)) {
      const slash = path.lastIndexOf('/') + 1
      files.set(path.slice(0, slash) + path.slice(slash).normalize().toLowerCase(), path)
    }
  }
  async function visit(directory: FileSystemDirectoryHandle, prefix: string) {
    // Enumeration errors invalidate the whole snapshot; never treat loss of
    // permission halfway through a refresh as deletion of the remaining songs.
    for await (const entry of directory.values()) {
      signal.throwIfAborted()
      if (entry.kind === 'file') add(prefix + entry.name, entry as FileSystemFileHandle)
      else if (!ignored.test(entry.name)) {
        await visit(entry as FileSystemDirectoryHandle, prefix + entry.name + '/')
      }
    }
  }
  if (source instanceof Map) {
    for (const [path, file] of source) {
      signal.throwIfAborted()
      if (!path.split('/').slice(0, -1).some(part => ignored.test(part))) add(path, file)
    }
  } else {
    await visit(source, '')
  }
  return { songs, files }
}

export async function scanLibrary(
  rootId: string, source: LocalSource, previous: LocalTrack[], signal: AbortSignal,
  progress: (done: number, total: number) => void,
  force = false,
) {
  signal.throwIfAborted()
  const { songs, files } = await discover(source, signal)
  signal.throwIfAborted()
  const existing = new Map(previous.filter(t => t.rootId === rootId).map(t => [t.path, t]))
  const tracks: LocalTrack[] = []
  const covers = new Map<string, Promise<number | undefined>>()
  function coverStamp(path: string) {
    if (!covers.has(path)) covers.set(path, readLocalFile(source, path).then(file => file.lastModified).catch(() => undefined))
    return covers.get(path)!
  }
  let done = 0
  let skipped = 0
  let reused = 0
  let accessError: Error | undefined
  progress(0, songs.length)
  await runBatch(songs, async ({ path, item }) => {
    if (accessError) return
    const prior = existing.get(path)
    try {
      const file = 'getFile' in item ? await item.getFile() : item
      if (signal.aborted) return
      const unchanged = !force && prior?.size === file.size && prior.modified === file.lastModified
      const tags = unchanged ? prior : await readTags(file)
      if (unchanged) reused++
      const { lyricPath, coverPath } = sidecars(path, files)
      const coverModified = coverPath ? await coverStamp(coverPath) : undefined
      tracks.push({
        ...tags, rootId, path, key: rootId + '/' + path, size: file.size, modified: file.lastModified,
        lyricPath, coverPath, coverModified, hasCover: !!(tags.embeddedCover || coverPath),
        hasLyrics: !!(tags.embeddedLyrics || lyricPath),
      })
    } catch (error) {
      if (error instanceof Error && ['NotAllowedError', 'SecurityError'].includes(error.name)) accessError = error
      else {
        // A locked or partially written file is still present. Retain its last
        // good index entry so a transient read error never erases its playlists.
        if (prior) tracks.push(prior)
        skipped++
      }
    }
    if (!accessError && !signal.aborted) progress(++done, songs.length)
  }, signal)
  signal.throwIfAborted()
  if (accessError) throw accessError
  const collator = new Intl.Collator('zh-CN', { numeric: true })
  tracks.sort((a, b) => collator.compare(a.path, b.path))
  return { tracks, skipped, reused }
}

// Tool callbacks report successful writes, so no folder enumeration is needed.
export async function refreshWritten(source: LocalSource, original: LocalTrack[], paths: Set<string>, lyrics: boolean) {
  const changed = new Map<string, LocalTrack>()
  let failed = 0
  const sidecars = lyrics && new Set([...paths].map(path => lyricFileName(path)))
  const rows = original.filter(t => paths.has(t.path) || (sidecars && sidecars.has(lyricFileName(t.path))))
  await runBatch(rows, async row => {
    if (lyrics) {
      changed.set(row.key, { ...row, lyricPath: lyricFileName(row.path), hasLyrics: true })
      return
    }
    try {
      const file = await readLocalFile(source, row.path)
      const tags = await readTags(file)
      changed.set(row.key, {
        ...row, ...tags, size: file.size, modified: file.lastModified,
        hasCover: !!(tags.embeddedCover || row.coverPath), hasLyrics: !!(tags.embeddedLyrics || row.lyricPath),
      })
    } catch { failed++ }
  })
  return { tracks: original.map(row => changed.get(row.key) ?? row), failed }
}

export async function readLocalArtwork(source: LocalSource, track: LocalTrack): Promise<Blob | undefined> {
  if (track.embeddedCover) {
    const image = await embeddedArtwork(await readLocalFile(source, track.path))
    if (image) return image
  }
  if (track.coverPath) return externalArtwork(await readLocalFile(source, track.coverPath))
}

export async function readLocalLyrics(source: LocalSource, track: LocalTrack): Promise<Lyrics> {
  if (track.lyricPath) {
    try {
      const lyric = await externalLyrics(await readLocalFile(source, track.lyricPath))
      if (lyric?.trim()) return { lyric }
    } catch (error) {
      if (!track.embeddedLyrics) throw error
    }
  }
  if (track.embeddedLyrics) return { lyric: await embeddedLyrics(await readLocalFile(source, track.path)) }
  return {}
}
