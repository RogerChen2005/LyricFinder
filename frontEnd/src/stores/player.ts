import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

import type { SongRef } from '../../../shared/contracts'

// Keep file identity separate from the numeric IDs used by online endpoints.
export type PlaylistItem = SongRef & { localKey?: string; localAlbumArtist?: string }
export const trackKey = (item: PlaylistItem) => item.localKey ?? item.id

export function libraryLink(key: string) {
  return { path: '/local', query: key.includes('/') ? { root: key.split('/', 1)[0] } : {} }
}

export function detailLink(kind: 'artist' | 'album', item: { name: string; id: number }, localKey?: string, by?: string) {
  return localKey
    ? { path: '/local', query: { ...libraryLink(localKey).query, [kind]: item.name, ...(by ? { by } : {}) } }
    : { path: '/' + kind, query: { id: item.id } }
}

export const usePlayerStore = defineStore('player', () => {
  const playlist = ref<PlaylistItem[]>([])
  const position = ref(-1)
  const song = computed<PlaylistItem | undefined>(() => playlist.value[position.value])
  const revision = ref(0)

  function select(index: number) {
    if (!playlist.value[index]) return
    position.value = index
    // Replaying the same track must reload it, reordering other tracks must not.
    revision.value++
  }

  function listen(item: PlaylistItem) {
    const index = playlist.value.findIndex(row => trackKey(row) === trackKey(item))
    select(index === -1 ? playlist.value.push(item) - 1 : index)
  }

  function listen_all(items: PlaylistItem[], startIndex = 0) {
    if (!items.length) return
    playlist.value = [...items]
    select(items[startIndex] ? startIndex : 0)
  }

  function enqueue(items: PlaylistItem[]) {
    const seen = new Set(playlist.value.map(trackKey))
    const additions = items.filter(item => {
      const key = trackKey(item)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    if (additions.length) playlist.value = playlist.value.concat(additions)
    return additions.length
  }

  function syncLocal(items: PlaylistItem[]) {
    if (!playlist.value.some(item => item.localKey)) return
    const latest = new Map(items.map(item => [item.localKey, item]))
    const current = position.value
    const updated: PlaylistItem[] = []
    let active = -1
    playlist.value.forEach((item, index) => {
      const replacement = item.localKey ? latest.get(item.localKey) : item
      if (!replacement) return
      if (index === current) active = updated.length
      updated.push(replacement)
    })
    playlist.value = updated
    position.value = active
    // Forgetting a folder should stop its current track, not start a network request.
    if (current !== -1 && active === -1) revision.value++
  }

  function next(item: PlaylistItem) {
    if (song.value && trackKey(song.value) === trackKey(item)) return
    const index = playlist.value.findIndex(row => trackKey(row) === trackKey(item))
    if (index !== -1) {
      playlist.value.splice(index, 1)
      if (index < position.value) position.value--
    }
    playlist.value.splice(position.value + 1, 0, item)
  }

  function clear() {
    playlist.value = []
    position.value = -1
    revision.value++
  }

  function remove(index: number) {
    if (!playlist.value[index]) return
    playlist.value.splice(index, 1)
    if (!playlist.value.length) clear()
    else if (index === position.value) select(index % playlist.value.length)
    else if (index < position.value) position.value--
  }

  function advance(direction: -1 | 1, shuffle: boolean) {
    const size = playlist.value.length
    if (!size) return
    const step = shuffle ? 1 + Math.floor(Math.random() * (size - 1)) : direction
    select(position.value === -1 ? 0 : (position.value + step + size) % size)
  }

  return { playlist, position, song, revision, select, listen, listen_all, enqueue, syncLocal, next, remove, clear, advance }
})
