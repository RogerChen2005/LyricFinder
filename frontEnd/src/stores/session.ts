import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { SessionStatus, UserInfo } from '../../../shared/contracts'
import api from '@/utils/request'
import { usePlayerStore } from './player'
import { useAppStore } from './index'

export const useSessionStore = defineStore('session', () => {
  const profile = ref<UserInfo | null>(null)
  const serverConfigured = ref(false)
  const loggedIn = computed(() => !!profile.value)
  let revision = 0

  function update(value: UserInfo | null) {
    revision++
    if (profile.value && profile.value.userid !== value?.userid) {
      usePlayerStore().clear()
      useAppStore().resetQueue()
    }
    profile.value = value
  }

  async function restore() {
    const start = revision
    const { data } = await api.get<SessionStatus>('/api/auth/session', { timeout: 5000 })
    if (start !== revision) return
    serverConfigured.value = data.serverConfigured
    update(data.profile)
  }

  async function refresh() {
    const start = revision
    const { data } = await api.post<UserInfo>('/api/auth/user', {})
    if (start === revision) update(data)
  }

  async function logout() {
    await api.post('/api/auth/logout', {})
    update(null)
  }

  return { profile, loggedIn, serverConfigured, update, restore, refresh, logout }
})
