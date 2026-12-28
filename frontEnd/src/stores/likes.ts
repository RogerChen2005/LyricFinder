import { defineStore } from 'pinia'
import { onScopeDispose, ref, watch } from 'vue'
import api from '@/utils/request'
import { useSessionStore } from './session'

export const useLikesStore = defineStore('likes', () => {
  const session = useSessionStore()
  const ids = ref(new Set<number>())
  const pending = ref(new Set<number>())
  const state = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
  let controller = new AbortController()

  // A single controller invalidates both reads and writes from a previous account.
  watch(() => session.profile?.userid, () => {
    controller.abort()
    controller = new AbortController()
    ids.value.clear()
    pending.value.clear()
    state.value = 'idle'
  }, { flush: 'sync' })
  onScopeDispose(() => controller.abort())

  async function load() {
    if (!session.loggedIn || state.value === 'loading' || state.value === 'ready') return
    const { signal } = controller
    state.value = 'loading'
    try {
      const { data } = await api.post<{ ids: number[] }>('/api/likes', {}, { signal })
      if (signal.aborted) return
      ids.value = new Set(data.ids)
      state.value = 'ready'
    } catch {
      if (!signal.aborted) state.value = 'error'
    }
  }

  function mark(id: number, liked: boolean) {
    if (liked) ids.value.add(id)
    else ids.value.delete(id)
  }

  async function toggle(id: number) {
    if (!session.loggedIn || state.value !== 'ready' || pending.value.has(id)) return
    const { signal } = controller
    const liked = !ids.value.has(id)
    pending.value.add(id)
    mark(id, liked)
    try {
      await api.post('/api/likes/set', { id, liked }, { signal })
    } catch (error) {
      if (signal.aborted) return
      mark(id, !liked)
      throw error
    } finally {
      if (!signal.aborted) pending.value.delete(id)
    }
  }

  return { ids, pending, state, load, toggle }
})
