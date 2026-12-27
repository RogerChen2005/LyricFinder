import { defineStore } from 'pinia'
import { ref } from 'vue'
import { DownloadQueue } from '@/services/queue.service'
import { loadSettings } from './settings'
export type { AppSettings } from './settings'

export const useAppStore = defineStore('app', () => {
  const settings = ref(loadSettings())
  const currentSettings = () => settings.value
  const queue = ref(new DownloadQueue(currentSettings))

  function resetQueue() {
    queue.value.cancel()
    queue.value = new DownloadQueue(currentSettings)
  }

  return { queue, settings, resetQueue }
})
