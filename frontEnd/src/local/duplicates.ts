import type { LocalTrack } from './types'

export type MatchBy = 'title' | 'filename' | 'size'

export function duplicateGroups(tracks: LocalTrack[], mode: MatchBy) {
  const groups = new Map<string, LocalTrack[]>()
  const clean = (s: string) => s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
  for (const track of tracks) {
    const key = mode === 'title' ? JSON.stringify([clean(track.title), clean(track.artist)])
      : mode === 'filename' ? clean(track.path.split('/').pop()!) : String(track.size)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(track)
  }
  return [...groups.values()].filter(group => group.length > 1)
}

// On-demand byte comparison also catches different tags on otherwise similar tracks.
// Compare against one explicitly identified file, in bounded chunks, without editing either.
export async function identicalFiles(left: Blob, right: Blob, signal: AbortSignal) {
  if (left.size !== right.size) return false
  const chunk = 1024 * 1024
  for (let offset = 0; offset < left.size; offset += chunk) {
    signal.throwIfAborted()
    const [a, b] = await Promise.all([left, right].map(file => file.slice(offset, offset + chunk).arrayBuffer()))
    signal.throwIfAborted()
    const bytes = new Uint8Array(b)
    if (!new Uint8Array(a).every((value, i) => value === bytes[i])) return false
  }
  return true
}
