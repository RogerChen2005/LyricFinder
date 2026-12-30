import type { LibraryRoot, LocalTrack } from './types'
import { readThumbnail, writeThumbnail } from './portable'
import { readLocalArtwork } from './scan'
import { canWrite } from './sources'

async function reduceCover(blob: Blob) {
  const image = await createImageBitmap(blob)
  try {
    const ratio = Math.min(1, 320 / Math.max(image.width, image.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * ratio))
    canvas.height = Math.max(1, Math.round(image.height * ratio))
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.84))
  } finally {
    image.close()
  }
}

// A root can be switched to read-only or cleared while a thumbnail is being
// resized. Verify ownership again before writing and wait for in-flight writes.
export function createThumbnails(current: (id: string) => LibraryRoot | undefined) {
  const pending = new Map<LocalTrack, Promise<Blob | undefined>>()
  const memory = new Map<LocalTrack, Blob>()
  const writes = new Map<string, Set<Promise<void>>>()
  const blocked = new Set<string>()
  const queue: (() => void)[] = []
  let running = 0

  async function load(root: LibraryRoot, track: LocalTrack) {
    const directory = root.source instanceof Map ? undefined : root.source
    const stored = directory && root.portableAt
      ? await readThumbnail(directory, track).catch(() => undefined) : undefined
    if (stored) return stored
    let small = memory.get(track)
    if (!small) {
      const full = await readLocalArtwork(root.source, track)
      if (!full) return
      const preview = await reduceCover(full).catch(() => undefined)
      if (!preview) return full
      small = preview
      if (current(root.id) === root) {
        if (memory.size >= 160) memory.delete(memory.keys().next().value!)
        memory.set(track, small)
      }
    }
    if (directory && root.portable && root.portableAt && await canWrite(directory).catch(() => false)
      && !blocked.has(root.id) && current(root.id) === root) {
      const task = writeThumbnail(directory, track, small).catch(() => {})
      if (!writes.has(root.id)) writes.set(root.id, new Set())
      const tasks = writes.get(root.id)!
      tasks.add(task)
      await task
      tasks.delete(task)
      if (!tasks.size) writes.delete(root.id)
    }
    return small
  }

  async function run(root: LibraryRoot, track: LocalTrack) {
    if (running >= 3) await new Promise<void>(resolve => queue.push(resolve))
    running++
    try {
      if (current(root.id) === root) return await load(root, track)
    } finally {
      running--
      queue.shift()?.()
    }
  }

  function get(root: LibraryRoot, track: LocalTrack) {
    const work = pending.get(track)
    if (work) return work
    const task = run(root, track).finally(() => { if (pending.get(track) === task) pending.delete(track) })
    pending.set(track, task)
    return task
  }

  async function pause(id: string) {
    blocked.add(id)
    await Promise.all(writes.get(id) ?? [])
    for (const track of pending.keys()) if (track.rootId === id) pending.delete(track)
  }
  function resume(id: string) { blocked.delete(id) }
  function forget(id: string) {
    for (const track of memory.keys()) if (track.rootId === id) memory.delete(track)
  }

  return { get, pause, resume, forget }
}
