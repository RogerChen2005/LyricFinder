import type { LocalTrack } from './types'
import { coverExtensions } from '@/services/files'

export function canEditCover(track: LocalTrack) {
  return coverExtensions.split(',').some(ext => track.path.toLowerCase().endsWith(ext))
}

export interface ToolScope {
  directory: FileSystemDirectoryHandle
  tracks: LocalTrack[]
  name: string
}

export async function trackDirectory(directory: FileSystemDirectoryHandle, path: string) {
  const parts = path.split('/')
  if (parts.some(part => !part || part === '.' || part === '..')) throw new Error('文件路径无效')
  let parent = directory
  for (const part of parts.slice(0, -1)) parent = await parent.getDirectoryHandle(part)
  return parent
}

export async function requireWriteAccess(directory: FileSystemDirectoryHandle) {
  const handle = directory as FileSystemDirectoryHandle & {
    requestPermission?: (options: { mode: 'readwrite' }) => Promise<PermissionState>
  }
  if (!handle.requestPermission || await handle.requestPermission({ mode: 'readwrite' }) !== 'granted') {
    throw new Error('未获得写入权限，原文件未修改。请授权后重试。')
  }
}
