import { watch } from 'vue'
import { useAppStore } from '@/stores'

export function setupTheme() {
  const store = useAppStore()
  const root = document.documentElement
  const system = window.matchMedia('(prefers-color-scheme: dark)')

  function apply() {
    const color = store.settings.background
    root.classList.toggle('dark', color !== 'system' || system.matches)
    if (color === 'system') root.style.removeProperty('--tint')
    else root.style.setProperty('--tint', color)
  }

  watch(() => store.settings.background, apply, { immediate: true })
  system.addEventListener('change', apply)
}
