<template>
  <div id="shell">
    <aside id="sidebar" class="glass">
      <div id="logo">
        <img :src="icon" alt="" />
        <span>LyricFinder</span>
      </div>
      <nav id="nav">
        <router-link v-for="item in navItems" :key="item.path" :to="item.path"
          :class="{ active: currentPath === item.path }" :title="item.label" :aria-label="item.label">
          <box-icon :name="item.icon" :type="item.type || 'regular'" :color="currentPath === item.path ? 'var(--accent)' : 'var(--text-color-secondary)'" />
          <span>{{ item.label }}</span>
          <el-badge v-if="item.badge" :value="store.queue?.length" :hidden="store.queue?.length === 0" />
        </router-link>
      </nav>
    </aside>
    <div id="content-area" :class="{ docked: playerVisible }">
      <header id="search-header">
        <div id="search-box" class="glass">
          <box-icon name="search" color="var(--text-color-tertiary)" size="18px" />
          <input ref="searchBox" v-model="search_text" @keydown.enter="search" aria-label="搜索"
            type="search" maxlength="200" :placeholder="compact ? '搜索音乐' : '搜索歌曲、歌手、专辑、歌单，或粘贴网易云链接…'" />
          <kbd v-if="!search_text">/</kbd>
        </div>
        <button id="show_button" class="glass" aria-label="展开播放器" v-if="!playerVisible" @click="playerVisible = true">
          <box-icon color="var(--accent)" type="solid" name="music" size="sm" />
        </button>
        <router-link class="account-link glass" :to="session.loggedIn ? '/user' : '/login'">
          <box-icon v-if="!session.loggedIn" size="19px" name="user" />
          <el-avatar v-if="session.profile" :size="30" :src="session.profile.avatarUrl" />
          <span>{{ session.profile?.nickname || '扫码登录' }}</span>
        </router-link>
      </header>
      <main id="main">
        <router-view></router-view>
      </main>
    </div>
  </div>
  <MusicPlayer v-model:visible="playerVisible" />
  <ChangelogDialog />
</template>

<script setup lang="ts">
import { computed, ref, watch, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useMediaQuery } from '@/composables/useMediaQuery'
import { useSessionStore } from '@/stores/session'
import { searchTarget } from '@/utils/navigation'
import { useAppStore } from '@/stores'
import MusicPlayer from './MusicPlayer.vue'
import ChangelogDialog from './ChangelogDialog.vue'
import icon from '@/assets/icon.png'

const navItems = [
  { path: '/', icon: 'home', label: '发现', type: '' },
  { path: '/list', icon: 'list-ul', label: '歌单', type: '' },
  { path: '/download', icon: 'download', label: '下载', type: '', badge: true },
  { path: '/tools', icon: 'wrench', label: '工具', type: '' },
  { path: '/user', icon: 'user', label: '账户', type: '' },
  { path: '/about', icon: 'info-circle', label: '关于', type: '' },
]

const compact = useMediaQuery('(max-width: 620px)')
const store = useAppStore()
const playerVisible = ref(false)
const router = useRouter()

const route = useRoute()
const session = useSessionStore()
const currentPath = computed(() => route.path === '/playlist' ? '/list' : route.path)
const search_text = ref('')
watch(() => route.query.key, key => {
  if (typeof key === 'string') search_text.value = key
}, { immediate: true })

const searchBox = ref<HTMLInputElement>()
function focusSearch(event: KeyboardEvent) {
  if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return
  if (event.target instanceof HTMLElement && event.target.closest('input, textarea, [contenteditable=true], [role=dialog]')) return
  if (document.querySelector('[role=dialog][aria-modal=true]')) return
  event.preventDefault()
  searchBox.value?.focus()
}
onMounted(() => window.addEventListener('keydown', focusSearch))
onUnmounted(() => window.removeEventListener('keydown', focusSearch))

function search(event: KeyboardEvent) {
  if (event.isComposing) return
  const target = searchTarget(search_text.value)
  if (target) router.push(target)
}
</script>

<style>
/* Global shared styles */
.footer {
  display: flex;
  align-items: center;
  flex-direction: row;
  justify-content: center;
}

.songlist_card {
  cursor: pointer;
  width: 170px;
  border: 1px solid var(--bd-color);
  border-radius: var(--radius-md);
  overflow: hidden;
  transition: transform var(--transition-base), box-shadow var(--transition-base), border-color var(--transition-base);
  background: var(--bg-color-solid);
}

.songlist_card:hover {
  transform: translateY(-4px);
  box-shadow: var(--shadow-lg);
  border-color: var(--accent-subtle);
}

.page {
  height: 100%;
  width: 100%;
  animation: enter 0.4s cubic-bezier(0.16, 1, 0.3, 1);
}

.button {
  padding-top: 3px;
  height: 30px;
  width: 50px;
  transition: var(--transition-fast);
}

#app {
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  width: 100%;
  height: 100%;
}
</style>

<style scoped>
#shell {
  display: flex;
  gap: var(--shell-gap);
  padding: var(--shell-gap);
  width: 100%;
  height: 100%;
  box-sizing: border-box;
}
#sidebar {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 0 0 var(--sidebar-width);
  box-sizing: border-box;
  border-radius: var(--radius-xl);
  padding: 22px 14px 16px;
  min-height: 0;
  overflow: auto;
}
#logo {
  display: flex;
  align-items: center;
  gap: 11px;
  margin: 0 7px 32px 9px;
  font-size: 20px;
  letter-spacing: -.7px;
  font-weight: 720;
}
#logo img { width: 32px; height: 32px; object-fit: contain; filter: drop-shadow(0 2px 3px #16315d13); }
#nav {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 6px;
}
#nav a {
  display: flex;
  align-items: center;
  gap: 13px;
  padding: 0 16px;
  height: 46px;
  flex-shrink: 0;
  font-weight: 500;
  border-radius: var(--radius-md);
  border: 1px solid transparent;
  font-size: 15px;
  color: var(--text-color-secondary);
  transition: background var(--transition-fast), color var(--transition-fast);
  text-decoration: none;
  position: relative;
}
#nav a:nth-last-child(2) { margin-top: auto; }
#nav a:hover, .account-link:hover { background: var(--surface-hover); color: var(--text-color); }
#nav a.active {
  background: var(--glass-selected);
  border-color: var(--glass-rim);
  color: var(--accent);
  font-weight: 650;
  box-shadow: inset 0 1px var(--glass-shine), var(--shadow-sm);
}
#nav a .el-badge { margin-left: auto; }
#content-area { flex: 1; display: flex; flex-direction: column; gap: var(--shell-gap); min-width: 0; }
#search-header { display: flex; align-items: center; gap: 12px; }
#search-box {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 16px;
  height: 46px;
  box-sizing: border-box;
  min-width: 0;
  width: min(530px, 100%);
  border-radius: 999px;
  transition: background var(--transition-fast), box-shadow var(--transition-fast);
}
#search-box:focus-within {
  background: var(--glass-thick);
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-subtle), var(--shadow-md);
}
#search-box input {
  width: 0;
  flex: 1;
  border: none;
  outline: none;
  background: transparent;
  font-size: 14px;
  color: var(--text-color);
}
#search-box input::placeholder { color: var(--text-color-secondary); }
kbd { border: 1px solid var(--bd-color-strong); padding: 2px 6px; font-size: 12px; border-radius: 6px; color: var(--text-color-secondary); }
#main {
  flex: 1;
  min-height: 0;
  overflow: auto;
  background: var(--pane);
  border: 1px solid var(--glass-rim);
  border-radius: var(--radius-xl);
  box-shadow: inset 0 1px var(--glass-shine), var(--glass-depth);
}
#show_button {
  width: 46px;
  height: 46px;
  flex: none;
  border-radius: 50%;
  margin-left: auto;
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: transform var(--transition-fast);
}
#show_button:hover { transform: scale(1.06); }
.docked { padding-bottom: 103px; }
.docked .account-link { margin-left: auto; }
.account-link {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 0 17px;
  font-size: 14px;
  font-weight: 550;
  color: var(--text-color);
  text-decoration: none;
  border-radius: 999px;
}
.account-link span { max-width: 128px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@media (max-width: 850px) {
  #sidebar { padding-inline: 8px; }
  #logo { margin: 0 auto 24px; }
  #logo span, #nav a span, kbd { display: none; }
  #nav a { justify-content: center; gap: 0; padding: 0; }
  #nav a .el-badge { position: absolute; right: 0; top: 0; }
}
@media (max-width: 620px) {
  #shell { padding-top: max(8px, env(safe-area-inset-top)); padding-bottom: calc(78px + env(safe-area-inset-bottom)); }
  #sidebar {
    z-index: 300;
    position: fixed;
    inset: auto var(--shell-gap) calc(8px + env(safe-area-inset-bottom));
    padding: 5px;
    border-radius: 26px;
  }
  #nav { flex-direction: row; gap: 0; }
  #nav a {
    height: 50px;
    flex: 1;
    flex-direction: column;
    gap: 1px;
    border-radius: 20px;
    font-size: 10px;
  }
  #nav a span { display: block; }
  #logo { display: none; }
  #main { border-radius: 20px; }
  .docked { padding-bottom: 79px; }
  #search-header { gap: 8px; }
  #search-box { padding-inline: 12px; }
  #search-box input { font-size: 16px; }
  #search-box input::placeholder { font-size: 14px; }
  .account-link { padding: 0 12px; font-size: 13px; gap: 5px; }
  .account-link span { max-width: 65px; }
  #search-box { flex: 1; }
}
</style>
