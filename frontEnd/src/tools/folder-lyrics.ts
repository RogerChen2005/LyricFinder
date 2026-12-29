import type { SongRef } from '../../../shared/contracts'
import { requireWriteAccess, trackDirectory, type ToolScope } from '@/local/tool-scope'
import { DirectoryWriter, lyricFileName, runBatch } from '@/services/files'
import { lyricBlob } from '@/services/lyrics.service'

export interface LocalTrack {
  title: string
  artist: string
  album: string
}

export interface MatchRow extends LocalTrack {
  fileName: string
  candidate?: SongRef
  status: 'ready' | 'review' | 'unmatched' | 'readError' | 'searchError' | 'saving' | 'done' | 'skipped' | 'empty' | 'failed'
}

function normalize(input: string) {
  return input.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
}

// Keep version labels such as "Live" intact. A tie or missing artist requires review.
export function matchTrack(local: LocalTrack, songs: SongRef[]): Pick<MatchRow, 'status' | 'candidate'> {
  const title = normalize(local.title)
  const artist = normalize(local.artist)
  const album = normalize(local.album)
  const ranked = songs.map(song => {
    const sameTitle = title && title === normalize(song.title)
    const sameArtist = artist && song.artists.some(a => normalize(a.name) === artist)
    const sameAlbum = album && album === normalize(song.album.name)
    return { song, score: (sameTitle ? 4 : 0) + (sameArtist ? 2 : 0) + (sameAlbum ? 1 : 0) }
  }).sort((a, b) => b.score - a.score)
  if (!ranked.length) return { status: 'unmatched', candidate: undefined }
  const best = ranked[0]
  const confident = best.score === (album ? 7 : 6) && best.score !== ranked[1]?.score
  return { candidate: best.song, status: confident ? 'ready' : 'review' }
}

export function canDownload(row: MatchRow) {
  return Boolean(row.candidate) && (row.status === 'ready' || row.status === 'failed')
}

const basename = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const lyricKey = (path: string) => lyricFileName(basename(path)).normalize().toLowerCase()

// Key by relative directory, not handle identity. A fresh lookup can yield
// different handles to the same directory, which must share write reservations.
function scopedFolders(scope: ToolScope, signal: AbortSignal) {
  async function inspect(path: string) {
    const directory = await trackDirectory(scope.directory, path)
    const lyrics = new Set<string>()
    const audio = new Set<string>()
    for await (const file of directory.values()) {
      signal.throwIfAborted()
      if (file.kind !== 'file') continue
      if (/\.lrc$/i.test(file.name)) lyrics.add(file.name.normalize().toLowerCase())
      else audio.add(file.name)
    }
    return { lyrics, audio, writer: new DirectoryWriter(directory, signal) }
  }
  const folders = new Map<string, ReturnType<typeof inspect>>()
  return (path: string) => {
    const parent = path.slice(0, path.lastIndexOf('/') + 1)
    if (!folders.has(parent)) folders.set(parent, inspect(path))
    return folders.get(parent)!
  }
}

export async function matchScopedTracks(
  scope: ToolScope, signal: AbortSignal,
  findMatch: (row: MatchRow) => Promise<void>,
  addRow: (row: MatchRow) => void,
) {
  const folder = scopedFolders(scope, signal)
  await runBatch(scope.tracks, async ({ path, title, artist, album }) => {
    const row: MatchRow = { fileName: path, title, artist, album, status: 'skipped' }
    try {
      const { audio, lyrics } = await folder(path)
      if (signal.aborted) return
      if (!audio.has(basename(path))) row.status = 'readError'
      else if (!lyrics.has(lyricKey(path))) await findMatch(row)
    } catch {
      row.status = 'readError'
    }
    if (!signal.aborted) addRow(row)
  }, signal)
}

export async function writeSelected(
  selected: MatchRow[],
  target: FileSystemDirectoryHandle | ToolScope,
  translate: boolean,
  signal: AbortSignal
) {
  const paths = 'tracks' in target ? new Set(target.tracks.map(track => track.path)) : undefined
  const batch = selected.filter(row => canDownload(row) && (!paths || paths.has(row.fileName)))
  if ('tracks' in target && batch.length) {
    signal.throwIfAborted()
    await requireWriteAccess(target.directory)
  }
  // Recheck the filesystem after manual review, including case variants of .lrc.
  const folder = 'tracks' in target ? scopedFolders(target, signal) : undefined
  const writer = new DirectoryWriter('tracks' in target ? target.directory : target, signal)
  await runBatch(batch, async row => {
    if (!row.candidate) return
    row.status = 'saving'
    try {
      const parent = await folder?.(row.fileName)
      if (signal.aborted) return
      if (parent && !parent.audio.has(basename(row.fileName))) {
        row.status = 'readError'
        return
      }
      if (parent?.lyrics.has(lyricKey(row.fileName))) {
        row.status = 'skipped'
        return
      }
      const blob = await lyricBlob(row.candidate.id, translate, signal)
      if (signal.aborted) return
      if (!blob) row.status = 'empty'
      else {
        const result = await (parent?.writer ?? writer).save(lyricFileName(basename(row.fileName)), blob)
        row.status = result === 'saved' ? 'done' : 'skipped'
        parent?.lyrics.add(lyricKey(row.fileName))
      }
    } catch {
      row.status = 'failed'
    }
  }, signal)
  const done = batch.filter(row => row.status === 'done').length
  const skipped = batch.filter(row => row.status === 'skipped' || row.status === 'empty').length
  return { done, skipped, failed: batch.length - done - skipped }
}
