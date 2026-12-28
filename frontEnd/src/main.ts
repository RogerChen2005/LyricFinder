import '@fontsource-variable/noto-sans-sc'
import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { installElementPlus } from './element-plus'
import AppIcon from './components/AppIcon'
import router from './router'
import App from './App.vue'
import api from './utils/request'
import { useSessionStore } from './stores/session'
import { setupTheme } from './services/theme.service.ts'

declare const __loader: { set(pct: number): void; done(): void }

const app = createApp(App)
__loader.set(20)

app.use(createPinia())
app.use(router)
__loader.set(50)

app.use(installElementPlus)
app.component('app-icon', AppIcon)
__loader.set(80)

setupTheme()

async function mount() {
  const session = useSessionStore()
  // Retire browser credentials without sending them to the service.
  try {
    localStorage.removeItem('cookie')
    localStorage.removeItem('profile')
  } catch { /* Browser storage may be disabled. */ }
  api.interceptors.response.use(response => response, error => {
    if (error.response?.status === 401) session.update(null)
    return Promise.reject(error)
  })
  const restore = () => session.restore().catch(() => { /* offline tools stay accessible */ })
  await Promise.all([restore(), router.isReady()])
  window.addEventListener('focus', restore)
  app.mount('#app')
}

void mount().finally(() => __loader.done())
