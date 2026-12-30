import { backupSelection } from '@/tools/batch-cover'
import { replaceTrack } from '@/tools/cover-backup'
import { canEditCover, requireWriteAccess, trackDirectory, type ToolScope } from './tool-scope'

export const tagLabels = {
  title: '歌名', artist: '歌手', album: '专辑', albumArtist: '专辑歌手', genre: '流派', year: '年份',
}
export type TagKey = keyof typeof tagLabels
export type TagValues = Record<TagKey, string>
export type TagPatch = Partial<TagValues>
export const tagKeys = Object.keys(tagLabels) as TagKey[]

export interface TagRow {
  path: string
  file: File
  before: TagValues
  changes: TagPatch
  done?: boolean
  error?: string
}

export function selectedTags(draft: TagValues, enabled: TagKey[]) {
  const patch: TagPatch = {}
  for (const key of enabled) {
    const value = draft[key].trim()
    if (value.length > 512 || /[\u0000-\u001f]/.test(value)) throw new Error(tagLabels[key] + '内容无效')
    if (key === 'year' && value && !/^[1-9]\d{3}$/.test(value)) throw new Error('请输入四位年份，或留空移除年份')
    patch[key] = value
  }
  return patch
}

export function changesFor(before: TagValues, patch: TagPatch) {
  const changes: TagPatch = {}
  for (const key of tagKeys) {
    if (patch[key] !== undefined && patch[key] !== before[key]) changes[key] = patch[key]
  }
  return changes
}

type Work = (file: File, patch?: TagPatch) => Promise<{ before: TagValues; output?: Blob }>

// Reuse one Wasm instance per batch. Keep at most one full audio file active,
// and terminate the worker immediately on cancellation or a decoder timeout.
async function withWorker<T>(signal: AbortSignal, run: (process: Work) => Promise<T>) {
  let worker: Worker | undefined
  const reset = () => { worker?.terminate(); worker = undefined }
  const process: Work = (file, patch) => {
    signal.throwIfAborted()
    const current = worker ??= new Worker(new URL('./tags.worker.ts', import.meta.url), { type: 'module' })
    let cancel: () => void
    let timeout: number
    return new Promise<Awaited<ReturnType<Work>>>((resolve, reject) => {
      cancel = () => reject(signal.reason)
      signal.addEventListener('abort', cancel)
      const fail = () => { reset(); reject(new Error('标签处理失败')) }
      current.onerror = current.onmessageerror = fail
      timeout = window.setTimeout(fail, 120000)
      current.onmessage = ({ data }) => data ? resolve(data) : reject(new Error('标签校验失败'))
      current.postMessage({ file, patch: patch && { ...patch } })
    }).finally(() => {
      signal.removeEventListener('abort', cancel)
      clearTimeout(timeout)
    })
  }
  try {
    return await run(process)
  } finally {
    reset()
  }
}

export async function previewTags(scope: ToolScope, patch: TagPatch, signal: AbortSignal, report: (text: string) => void) {
  return withWorker(signal, async process => {
    const rows: TagRow[] = []
    const skipped: string[] = []
    let unchanged = 0
    const tracks = [...new Map(scope.tracks.map(t => [t.path, t])).values()]
    for (const [i, track] of tracks.entries()) {
      signal.throwIfAborted()
      report('读取原标签 ' + (i + 1) + ' / ' + tracks.length)
      if (!canEditCover(track) || track.size > 256 * 1024 * 1024) {
        skipped.push(track.path + ' · 格式不支持或超过 256 MB')
        continue
      }
      try {
        const parent = await trackDirectory(scope.directory, track.path)
        const file = await (await parent.getFileHandle(track.path.split('/').pop()!)).getFile()
        if (file.size !== track.size || file.lastModified !== track.modified) {
          skipped.push(track.path + ' · 文件已变动，请重新扫描')
          continue
        }
        const { before } = await process(file)
        const changes = changesFor(before, patch)
        if (Object.keys(changes).length) rows.push({ path: track.path, file, before, changes })
        else unchanged++
      } catch {
        signal.throwIfAborted()
        skipped.push(track.path + ' · 无法读取文件或标签')
      }
    }
    signal.throwIfAborted()
    return { rows, skipped, unchanged }
  })
}

export async function saveTags(
  directory: FileSystemDirectoryHandle, rows: TagRow[], signal: AbortSignal,
  report: (text: string) => void, onBackup: (name: string) => void,
) {
  signal.throwIfAborted()
  await requireWriteAccess(directory)
  const backups = await backupSelection(directory, rows, signal, report, onBackup)
  await withWorker(signal, async process => {
    for (const [i, row] of rows.entries()) {
      signal.throwIfAborted()
      report('校验并写入 ' + (i + 1) + ' / ' + rows.length)
      row.error = undefined
      const backup = backups.get(row)!
      try {
        const { output } = await process(backup, row.changes)
        if (!output) throw new Error('写入失败')
        const parent = await trackDirectory(directory, row.path)
        await replaceTrack(parent, row.file, backup, output, signal)
        row.done = true
      } catch (e) {
        signal.throwIfAborted()
        row.error = e instanceof Error ? e.message : '写入失败'
      }
    }
  })
}
