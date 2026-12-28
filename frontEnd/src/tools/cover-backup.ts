// File System Access streams stage writes until close(). Verify both files first.
async function sameBytes(a: File, b: File, signal: AbortSignal) {
  if (a.size !== b.size) return false
  const chunk = 2 * 1024 * 1024
  for (let start = 0; start < a.size; start += chunk) {
    signal.throwIfAborted()
    const [left, right] = await Promise.all([a, b].map(file => file.slice(start, start + chunk).arrayBuffer()))
    const expected = new Uint8Array(left)
    const actual = new Uint8Array(right)
    if (!expected.every((value, i) => actual[i] === value)) return false
  }
  return true
}

export async function backupFolder(directory: FileSystemDirectoryHandle) {
  const timestamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
  const name = 'LyricFinder-备份-' + timestamp + '-' + crypto.randomUUID().slice(0, 8)
  return directory.getDirectoryHandle(name, { create: true })
}

export async function backupTrack(directory: FileSystemDirectoryHandle, original: File, signal: AbortSignal) {
  signal.throwIfAborted()
  try {
    await directory.getFileHandle(original.name)
    throw new Error('备份已存在')
  } catch (e) {
    if (!(e instanceof Error) || e.name !== 'NotFoundError') throw e
  }
  const target = await directory.getFileHandle(original.name, { create: true })
  const stream = await target.createWritable()
  try {
    await stream.write(original)
    signal.throwIfAborted()
    await stream.close()
  } catch (e) {
    await stream.abort().catch(() => {})
    throw e
  }
  const backup = await target.getFile()
  if (!await sameBytes(original, backup, signal)) throw new Error('备份校验失败')
  return backup
}

export async function replaceTrack(
  directory: FileSystemDirectoryHandle, original: File, backup: File, output: Blob, signal: AbortSignal,
) {
  signal.throwIfAborted()
  const target = await directory.getFileHandle(original.name)
  const stream = await target.createWritable()
  try {
    await stream.write(output)
    const current = await target.getFile()
    if (current.lastModified !== original.lastModified || !await sameBytes(backup, current, signal)) {
      throw new Error('原文件已变动，请重新扫描')
    }
    signal.throwIfAborted()
    await stream.close()
  } catch (e) {
    await stream.abort().catch(() => {})
    throw e
  }
}
