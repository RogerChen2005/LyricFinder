import type { LocalSource } from './types'

type ReadHandle = FileSystemDirectoryHandle & {
  queryPermission?: (descriptor: { mode: 'read' }) => Promise<PermissionState>
  requestPermission?: (descriptor: { mode: 'read' }) => Promise<PermissionState>
}

export async function canRead(source: LocalSource, prompt = false) {
  if (source instanceof Map) return true
  const handle: ReadHandle = source
  // Chromium only allows a permission prompt during a user gesture.
  const check = prompt ? handle.requestPermission ?? handle.queryPermission : handle.queryPermission
  return !check || await check.call(handle, { mode: 'read' }) === 'granted'
}

export async function canWrite(source: FileSystemDirectoryHandle) {
  const handle = source as FileSystemDirectoryHandle & {
    queryPermission?: (descriptor: { mode: 'readwrite' }) => Promise<PermissionState>
  }
  return !!handle.queryPermission && await handle.queryPermission({ mode: 'readwrite' }) === 'granted'
}

export function temporaryFiles(files: File[]) {
  const selection = new Map<string, File>()
  let name = ''
  for (const file of files) {
    const parts = file.webkitRelativePath?.split('/') ?? []
    if (parts.length > 1) name = parts.shift()!
    const path = parts.join('/') || file.name
    selection.set(path, file)
  }
  return { name: name || '临时文件', source: selection }
}

// Names aren't identities. Two separate USB drives can both contain Music/.
export async function matchFolder(picked: FileSystemDirectoryHandle, roots: { id: string; source: LocalSource }[]) {
  for (const { id, source } of roots) {
    if (source instanceof Map) continue
    if (await picked.isSameEntry(source).catch(() => false)) return id
    const inside = await source.resolve?.(picked).catch(() => null)
    const parent = await picked.resolve?.(source).catch(() => null)
    if (inside || parent) throw new Error('与已添加的文件夹重叠，请选择其他位置或先移除原目录')
  }
}
