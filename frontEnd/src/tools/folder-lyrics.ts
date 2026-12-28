import type { SongRef } from '../../../shared/contracts'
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

export async function writeSelected(
  selected: MatchRow[],
  directory: FileSystemDirectoryHandle,
  translate: boolean,
  signal: AbortSignal
) {
  const writer = new DirectoryWriter(directory, signal)
  const batch = selected.filter(canDownload)
  await runBatch(batch, async row => {
    if (!row.candidate) return
    row.status = 'saving'
    try {
      const blob = await lyricBlob(row.candidate.id, translate, signal)
      if (signal.aborted) return
      if (!blob) row.status = 'empty'
      else {
        const result = await writer.save(lyricFileName(row.fileName), blob)
        row.status = result === 'saved' ? 'done' : 'skipped'
      }
    } catch {
      row.status = 'failed'
    }
  }, signal)
  const done = batch.filter(row => row.status === 'done').length
  const skipped = batch.filter(row => row.status === 'skipped' || row.status === 'empty').length
  return { done, skipped, failed: batch.length - done - skipped }
}
