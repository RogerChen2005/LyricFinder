import type { LibraryRoot, LocalList } from './types'
import { portableDirectory } from './portable'

const fileName = 'playlists.json'
const maxBytes = 16 * 1024 * 1024

export function portableLists(root: LibraryRoot, lists: LocalList[]) {
  const files = new Map(root.tracks.map(t => [t.key, t.path]))
  return lists.flatMap(list => {
    const paths = list.keys.map(key => files.get(key)).filter((path): path is string => !!path)
    return paths.length ? [{ name: list.name, paths }] : []
  })
}

async function load(file: File) {
  if (!file.size || file.size > maxBytes) throw new Error('随库歌单为空或过大')
  const data = JSON.parse(await file.text())
  if (data?.app !== 'LyricFinder' || data.version !== 1 || !Array.isArray(data.lists)
    || !data.lists.every((list: { name: string; paths: string[] }) => typeof list?.name === 'string'
      && list.name.trim() && list.name.length <= 50 && Array.isArray(list.paths)
      && list.paths.every(path => typeof path === 'string'))) throw new Error('无法识别随库歌单，已保留原文件')
  return data.lists as { name: string; paths: string[] }[]
}

export async function writeLists(source: FileSystemDirectoryHandle, lists: ReturnType<typeof portableLists>) {
  const directory = await portableDirectory(source)
  if (!directory) throw new Error('请先开启随库缓存')
  const data = new Blob([JSON.stringify({ app: 'LyricFinder', version: 1, lists })])
  if (data.size > maxBytes) throw new Error('清单超过 16 MB，无法保存')
  let handle: FileSystemFileHandle
  try {
    handle = await directory.getFileHandle(fileName)
    await load(await handle.getFile())
  } catch (e) {
    if (!(e instanceof Error && e.name === 'NotFoundError')) throw e
    handle = await directory.getFileHandle(fileName, { create: true })
    if ((await handle.getFile()).size) throw new Error('歌单文件已变动，请重试')
  }
  const stream = await handle.createWritable()
  try {
    await stream.write(data)
    await stream.close()
  } catch (error) {
    await stream.abort().catch(() => {})
    throw error
  }
}

export async function readLists(root: LibraryRoot) {
  if (root.source instanceof Map) return []
  const directory = await portableDirectory(root.source)
  if (!directory) return []
  const handle = await directory.getFileHandle(fileName).catch((e: unknown) => {
    if (!(e instanceof Error && e.name === 'NotFoundError')) throw e
  })
  if (!handle) return []
  const lists = await load(await handle.getFile())
  // Resolve only against indexed tracks. A list on a removable drive can
  // never grant access to another directory or introduce arbitrary paths.
  const keys = new Map(root.tracks.map(t => [t.path, t.key]))
  return lists.flatMap(list => {
    const found = new Set(list.paths.map(path => keys.get(path)).filter((key): key is string => !!key))
    return found.size ? [{ name: list.name.trim(), keys: [...found] }] : []
  })
}
