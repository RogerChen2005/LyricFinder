import type { SearchAlbum } from '../../../shared/contracts'
import { trackDirectory, type ToolScope } from '@/local/tool-scope'
import { runBatch } from '@/services/files'
import { albumArtwork, audioExtensions, readTrack, searchAlbums, thumbnail, writeArtwork } from './cover'
import { backupFolder, backupTrack, replaceTrack } from './cover-backup'

export interface CoverRow {
  path: string
  file: File
  title: string
  hasCover: boolean
  selected: boolean
  done?: boolean
  error?: string
}

export interface CoverGroup {
  key: string
  album: string
  artist: string
  tracks: CoverRow[]
  candidate?: SearchAlbum
  status: 'pending' | 'exact' | 'review' | 'missing' | 'failed' | 'manual'
}

const normalize = (text: string) => text.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()

// Never auto-select a different edition, an ambiguous result or an incomplete match.
export function matchAlbum(album: string, artist: string, results: SearchAlbum[]) {
  const sameTitle = results.filter(item => normalize(item.name) === normalize(album))
  const exact = sameTitle.filter(item => normalize(item.artist) === normalize(artist))
  const candidate = exact[0] ?? sameTitle[0] ?? results[0]
  const status = !candidate ? 'missing' : exact.length === 1 && normalize(artist) && normalize(album) ? 'exact' : 'review'
  return { candidate, status } as const
}

export async function scanCovers(directory: FileSystemDirectoryHandle, skipExisting: boolean,
  signal: AbortSignal, report: (message: string) => void, tracks?: ToolScope['tracks']) {
  const entries: { path: string; handle?: FileSystemFileHandle }[] = []
  if (tracks) {
    // The library selection can span subfolders. Never widen it to a directory scan.
    for (const path of new Set(tracks.map(track => track.path))) entries.push({ path })
  } else {
    for await (const handle of directory.values()) {
      signal.throwIfAborted()
      if (handle.kind === 'file' && audioExtensions.split(',').some(ext => handle.name.toLowerCase().endsWith(ext))) {
        entries.push({ path: handle.name, handle: handle as FileSystemFileHandle })
      }
    }
  }
  const groups = new Map<string, CoverGroup>()
  const skipped: string[] = []
  const errors: string[] = []
  let count = 0
  await runBatch(entries, async ({ path, handle }) => {
    try {
      if (!handle) {
        const parent = await trackDirectory(directory, path)
        handle = await parent.getFileHandle(path.slice(path.lastIndexOf('/') + 1))
      }
      const song = await readTrack(await handle.getFile(), false)
      if (skipExisting && song.hasCover) {
        skipped.push(path)
        return
      }
      const album = song.album.trim()
      const artist = song.albumArtist.trim()
      const key = JSON.stringify([normalize(album), normalize(artist), album && artist ? '' : path])
      if (!groups.has(key)) groups.set(key, { key, album, artist, tracks: [], status: 'pending' })
      groups.get(key)!.tracks.push({ path, file: song.file, title: song.title, hasCover: song.hasCover, selected: false })
    } catch (e) {
      errors.push(path + ' · ' + (e instanceof Error ? e.message : '无法读取'))
    } finally {
      report('读取标签 ' + ++count + ' / ' + entries.length)
    }
  }, signal)
  signal.throwIfAborted()
  count = 0
  const list = [...groups.values()]
  await runBatch(list, async group => {
    try {
      if (!group.album || !group.artist) {
        group.status = 'missing'
        return
      }
      const results = await searchAlbums(group.album + ' ' + group.artist, signal)
      const { candidate, status } = matchAlbum(group.album, group.artist, results)
      group.candidate = candidate
      group.status = candidate && !thumbnail(candidate.cover_img) ? 'review' : status
      for (const row of group.tracks) row.selected = group.status === 'exact' && !row.hasCover
    } catch {
      group.status = 'failed'
    } finally {
      report('匹配专辑 ' + ++count + ' / ' + list.length)
    }
  }, signal)
  signal.throwIfAborted()
  const collator = new Intl.Collator('zh-CN', { numeric: true })
  for (const group of list) group.tracks.sort((a, b) => collator.compare(a.path, b.path))
  list.sort((a, b) => collator.compare(a.album, b.album) || collator.compare(a.artist, b.artist))
  return { groups: list, skipped: skipped.sort(collator.compare), errors: errors.sort(collator.compare) }
}

export function selection(groups: CoverGroup[]) {
  return groups.flatMap(group => {
    const tracks = group.tracks.filter(row => row.selected && !row.done)
    return group.candidate && tracks.length ? [{ album: group.candidate, tracks }] : []
  })
}

export async function backupSelection<T extends { path: string; file: File }>(
  directory: FileSystemDirectoryHandle, rows: T[],
  signal: AbortSignal, report: (message: string) => void, onBackup: (folder: string) => void) {
  const backups = new Map<T, File>()
  signal.throwIfAborted()
  const folder = await backupFolder(directory)
  onBackup(folder.name)
  // This barrier applies to the entire selection, even across album groups.
  for (const row of rows) {
    report('备份并校验 ' + (backups.size + 1) + ' / ' + rows.length)
    try {
      let destination = folder
      for (const part of row.path.split('/').slice(0, -1)) {
        signal.throwIfAborted()
        destination = await destination.getDirectoryHandle(part, { create: true })
      }
      backups.set(row, await backupTrack(destination, row.file, signal))
    } catch {
      signal.throwIfAborted()
      throw new Error('无法完成「' + row.path + '」的备份，所有原文件均未替换。请检查剩余空间和文件权限后重新扫描。')
    }
  }
  return backups
}

export async function saveCovers(directory: FileSystemDirectoryHandle, selected: ReturnType<typeof selection>,
  signal: AbortSignal, report: (message: string) => void, onBackup: (folder: string) => void) {
  const rows = selected.flatMap(group => group.tracks)
  const backups = await backupSelection(directory, rows, signal, report, onBackup)
  let written = 0
  let processed = 0
  for (const { album, tracks } of selected) {
    signal.throwIfAborted()
    report('获取封面 · ' + album.name)
    const image = await albumArtwork(album, signal).catch(() => undefined)
    for (const row of tracks) {
      signal.throwIfAborted()
      report('写入并校验 ' + ++processed + ' / ' + rows.length)
      const backup = backups.get(row)!
      try {
        if (!image) throw new Error('无法获取专辑封面')
        const copy = await writeArtwork(backup, image.blob, signal)
        const parent = await trackDirectory(directory, row.path)
        await replaceTrack(parent, row.file, backup, copy, signal)
        row.done = true
        row.selected = false
        row.error = ''
        written++
      } catch (e) {
        signal.throwIfAborted()
        row.error = e instanceof Error ? e.message : '写入失败'
      }
    }
  }
  return { written, failed: rows.length - written }
}
