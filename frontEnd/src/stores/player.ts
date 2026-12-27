import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

import type { SongRef as PlaylistItem } from '../../../shared/contracts'
export type { PlaylistItem }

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
    const index = playlist.value.findIndex(row => row.id === item.id)
    select(index === -1 ? playlist.value.push(item) - 1 : index)
  }

  function listen_all(items: PlaylistItem[]) {
    if (!items.length) return
    playlist.value = [...items]
    select(0)
  }

  function next(item: PlaylistItem) {
    if (song.value?.id === item.id) return
    const index = playlist.value.findIndex(row => row.id === item.id)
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

  return { playlist, position, song, revision, select, listen, listen_all, next, remove, clear, advance }
})
