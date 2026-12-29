type Picker = (options: { mode: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>
export const coverExtensions = '.mp3,.flac,.m4a,.wav,.ogg,.opus'

export function canPickDirectory() {
  return typeof (window as Window & { showDirectoryPicker?: Picker }).showDirectoryPicker === 'function'
}

// A missing API supports browser download fallback. Cancellation must propagate
// to the caller so a cancelled picker never starts browser downloads.
export function pickDirectory(mode: 'read' | 'readwrite' = 'readwrite') {
  return (window as Window & { showDirectoryPicker?: Picker }).showDirectoryPicker?.({ mode })
}

export function isCancelled(error: unknown) {
  return error instanceof Error && error.name === 'AbortError'
}

export function lyricFileName(name: string) {
  return name.replace(/\.[^.]+$/, '') + '.lrc'
}

export async function runBatch<T>(items: T[], process: (item: T) => Promise<void>, signal?: AbortSignal) {
  let cursor = 0
  async function worker() {
    while (!signal?.aborted && cursor < items.length) await process(items[cursor++])
  }
  await Promise.all(Array.from({ length: Math.min(3, items.length) }, worker))
}

// A directory is bound to one batch. Reserve names before awaiting I/O to
// prevent workers handling e.g. X.flac and X.mp3 from racing to write X.lrc.
export class DirectoryWriter {
  private pending = new Set<string>()
  constructor(private readonly directory: FileSystemDirectoryHandle, private readonly signal?: AbortSignal) {}

  async save(name: string, blob: Blob): Promise<'saved' | 'skipped'> {
    const key = name.normalize().toLowerCase()
    if (this.pending.has(key)) return 'skipped'
    this.pending.add(key)
    try {
      try {
        await this.directory.getFileHandle(name)
        return 'skipped'
      } catch (error) {
        if (!(error instanceof Error) || error.name !== 'NotFoundError') throw error
      }

      this.signal?.throwIfAborted()
      const file = await this.directory.getFileHandle(name, { create: true })
      if ((await file.getFile()).size) return 'skipped'
      const writable = await file.createWritable()
      try {
        this.signal?.throwIfAborted()
        await writable.write(blob)
        this.signal?.throwIfAborted()
        await writable.close()
        return 'saved'
      } catch (error) {
        await writable.abort().catch(() => {})
        throw error
      }
    } finally {
      this.pending.delete(key)
    }
  }
}

export async function saveFile(name: string, blob: Blob, writer?: DirectoryWriter) {
  if (writer) return writer.save(name, blob)
  const url = URL.createObjectURL(blob)
  try {
    const link = document.createElement('a')
    link.href = url
    link.download = name
    document.body.appendChild(link)
    try {
      link.click()
    } finally {
      link.remove()
    }
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return 'saved'
}
