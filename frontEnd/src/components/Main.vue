<template>
  <div id="shell" :inert="fullscreen">
    <aside id="sidebar" class="glass">
      <div id="logo">
        <img :src="icon" alt="" />
        <span>LyricFinder</span>
      </div>
      <nav id="nav">
        <template v-for="item in navItems" :key="item.path">
          <router-link :to="item.path"
            :class="{ active: currentPath === item.path }" :title="item.label" :aria-label="item.label">
            <app-icon :name="item.icon" :color="currentPath === item.path ? 'var(--accent)' : 'var(--text-color-secondary)'" />
            <span>{{ item.label }}</span>
            <el-badge v-if="item.badge" :value="store.queue?.length" :hidden="store.queue?.length === 0" />
          </router-link>
          <div v-if="item.path === '/local' && currentPath === '/local' && library.roots.length" class="roots" aria-label="切换音乐库">
            <router-link to="/local" :class="{ chosen: !route.query.root }" aria-label="全部音乐">
              <LibraryBig /><span>全部音乐</span><small>{{ library.tracks.length }}</small>
            </router-link>
            <router-link v-for="root in library.roots" :key="root.id" :to="{ path: '/local', query: { root: root.id } }"
              :class="{ chosen: route.query.root === root.id }" :aria-label="library.names.get(root.id)" :title="library.names.get(root.id)">
              <FolderLock v-if="library.locked.has(root.id)" /><Folder v-else />
              <span>{{ library.names.get(root.id) }}</span><small>{{ root.tracks.length }}</small>
            </router-link>
          </div>
        </template>
      </nav>
    </aside>
    <div id="content-area">
      <header id="search-header">
        <div id="search-box" class="glass">
          <app-icon name="search" color="var(--text-color-tertiary)" size="18px" />
          <input v-if="route.path === '/local'" ref="searchBox" v-model="library.query"
            type="search" maxlength="200" aria-label="搜索本地音乐" :placeholder="compact ? '搜索本地音乐' : '搜索本地歌曲、专辑、歌手或文件名…'" />
          <input v-else ref="searchBox" v-model="search_text" @keydown.enter="search" aria-label="搜索"
            type="search" maxlength="200" :placeholder="compact ? '搜索音乐' : '搜索歌曲、歌手、专辑、歌单，或粘贴网易云链接…'" />
          <kbd v-if="!(route.path === '/local' ? library.query : search_text)">/</kbd>
        </div>
        <router-link class="account-link glass" :to="session.loggedIn ? '/user' : '/login'">
          <app-icon v-if="!session.loggedIn" size="19px" name="user" />
          <el-avatar v-if="session.profile" :size="30" :src="session.profile.avatarUrl" />
          <span>{{ session.profile?.nickname || '扫码登录' }}</span>
        </router-link>
      </header>
      <main id="main">
        <router-view></router-view>
      </main>
    </div>
  </div>
  <MusicPlayer v-model:fullscreen="fullscreen" />
  <ChangelogDialog />
</template>

<script setup lang="ts">
import { computed, ref, watch, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Folder, FolderLock, LibraryBig } from '@lucide/vue'
import { useMediaQuery } from '@/composables/useMediaQuery'
import { useSessionStore } from '@/stores/session'
import { useLocalLibrary } from '@/stores/local'
import { searchTarget } from '@/utils/navigation'
import { useAppStore } from '@/stores'
import MusicPlayer from './MusicPlayer.vue'
import ChangelogDialog from './ChangelogDialog.vue'
import icon from '@/assets/icon.png'

const navItems = [
  { path: '/', icon: 'home', label: '发现' },
  { path: '/local', icon: 'library', label: '本地' },
  { path: '/list', icon: 'list-ul', label: '歌单' },
  { path: '/download', icon: 'download', label: '下载', badge: true },
  { path: '/tools', icon: 'wrench', label: '工具' },
  { path: '/user', icon: 'user', label: '账户' },
  { path: '/about', icon: 'info-circle', label: '关于' },
]

const compact = useMediaQuery('(max-width: 620px)')
const fullscreen = ref(false)
const store = useAppStore()
const router = useRouter()

const route = useRoute()
const session = useSessionStore()
const library = useLocalLibrary()
const currentPath = computed(() => route.path === '/playlist' ? '/list' : route.path)
const search_text = ref('')
watch(() => route.query.key, key => {
  if (typeof key === 'string') search_text.value = key
}, { immediate: true })

const searchBox = ref<HTMLInputElement>()
function focusSearch(event: KeyboardEvent) {
  if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return
  if (event.target instanceof HTMLElement && event.target.closest('input, textarea, [contenteditable=true], [role=dialog]')) return
  if (fullscreen.value || document.querySelector('dialog[open], [role=dialog][aria-modal=true]')) return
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
  padding: var(--shell-gap) 0 0 var(--shell-gap);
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
  margin-bottom: var(--shell-gap);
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
#nav > a:nth-last-child(2) { margin-top: auto; }
.roots { padding: 0 0 0 12px; max-height: 30vh; overflow-y: auto; }
#nav .roots a { gap: 8px; height: 35px; padding: 0 12px; font-size: 13px; border-radius: 10px; }
#nav .roots .chosen { color: var(--text-color); background: var(--surface); font-weight: 650; }
.roots svg { flex: none; width: 15px; }
.roots span { flex: 1; min-width: 0; width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.roots small { font-weight: 450; font-variant-numeric: tabular-nums; color: var(--text-color-tertiary); }
#nav a:hover, .account-link:hover { background: var(--surface-hover); color: var(--text-color); }
#nav a.active {
  background: var(--glass-selected);
  border-color: var(--glass-rim);
  color: var(--accent);
  font-weight: 650;
  box-shadow: inset 0 1px var(--glass-shine), var(--shadow-sm);
}
#nav a .el-badge { margin-left: auto; }
#content-area { flex: 1; display: flex; flex-direction: column; min-width: 0; }
#search-header { display: flex; align-items: center; gap: 12px; padding-inline: var(--inset); }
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
  scroll-padding-bottom: var(--scroll-tail);
}
.account-link {
  margin-left: auto;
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
  .roots { display: none; }
  #sidebar { padding-inline: 8px; }
  #logo { margin: 0 auto 24px; }
  #logo span, #nav a span, kbd { display: none; }
  #nav a { justify-content: center; gap: 0; padding: 0; }
  #nav a .el-badge { position: absolute; right: 0; top: 0; }
}
@media (max-width: 620px) {
  #shell { padding: max(10px, env(safe-area-inset-top)) 0 0; }
  #shell::after {
    content: '';
    position: fixed;
    pointer-events: none;
    inset: auto 0 0;
    height: var(--scroll-tail);
    z-index: 290;
    background: linear-gradient(transparent, var(--bg-color) 96%);
  }
  #sidebar {
    z-index: 300;
    position: fixed;
    inset: auto var(--shell-gap) calc(8px + env(safe-area-inset-bottom));
    margin: 0;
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
  #search-header { gap: 8px; }
  #search-box { padding-inline: 12px; }
  #search-box input { font-size: 16px; }
  #search-box input::placeholder { font-size: 14px; }
  .account-link { padding: 0 12px; font-size: 13px; gap: 5px; }
  .account-link span { max-width: 65px; }
  #search-box { flex: 1; }
}
</style>
