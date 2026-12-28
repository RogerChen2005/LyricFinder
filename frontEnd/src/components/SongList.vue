<template>
  <section class="library">
    <header>
      <h1>我的歌单</h1>
      <template v-if="session.loggedIn">
        <el-button :loading="loading" @click="load">刷新</el-button>
        <el-button type="primary" @click="creating = true">新建歌单</el-button>
      </template>
    </header>
    <el-empty v-if="!session.loggedIn" description="登录网易云音乐后即可管理个人歌单">
      <el-button type="primary" @click="router.push('/login')">前往登录</el-button>
    </el-empty>
    <template v-else>
      <el-tabs v-model="group" @tab-change="page = 1">
        <el-tab-pane :label="'我创建的 (' + owned.length + ')'" name="owned" />
        <el-tab-pane :label="'我收藏的 (' + collected.length + ')'" name="collected" />
      </el-tabs>
      <div v-loading="loading" class="library-content">
        <el-empty v-if="error" :description="error">
          <el-button @click="load">重试</el-button>
        </el-empty>
        <el-empty v-else-if="!loading && !items.length"
          :description="group === 'owned' ? '还没有创建歌单' : '还没有收藏歌单，试试搜索喜欢的歌单'"/>
        <div v-else class="cards">
          <router-link v-for="item in visible" :key="item.id" :to="{ path: '/playlist', query: { id: item.id } }" class="card">
            <img v-if="item.img_url" loading="lazy" :src="item.img_url" alt="" />
            <div v-else class="placeholder"><box-icon name="music" color="var(--accent)" /></div>
            <strong :title="item.list_name">{{ item.list_name }}</strong>
            <span>{{ item.count }} 首{{ item.special ? ' · 内置歌单' : '' }}</span>
          </router-link>
        </div>
      </div>
      <el-pagination v-model:current-page="page" :page-size="pageSize" background hide-on-single-page
        :pager-count="5" layout="prev, pager, next" :total="items.length" />
      <PlaylistNameDialog v-if="creating" @close="creating = false"
        @saved="id => router.push({ path: '/playlist', query: { id } })" />
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useSessionStore } from '@/stores/session'
import { pageSize, playlistError, playlists, type LibraryItem } from '@/services/playlist.service'
import PlaylistNameDialog from './display/PlaylistNameDialog.vue'

const router = useRouter()
const session = useSessionStore()
const list = ref<LibraryItem[]>([])
const owned = computed(() => list.value.filter(item => item.owned))
const collected = computed(() => list.value.filter(item => !item.owned))
const group = ref('owned')
const page = ref(1)
const items = computed(() => group.value === 'owned' ? owned.value : collected.value)
const visible = computed(() => items.value.slice((page.value - 1) * pageSize, page.value * pageSize))
const creating = ref(false)
const loading = ref(false)
const error = ref('')
let pending: AbortController | undefined

// Read afresh on every visit so mutations made from search and detail pages are reflected here.
async function load() {
  pending?.abort()
  if (!session.loggedIn) return
  pending = new AbortController()
  const { signal } = pending
  loading.value = true
  error.value = ''
  try {
    const result = await playlists.mine(signal)
    if (signal.aborted) return
    list.value = result
    page.value = 1
  } catch (err) {
    if (!signal.aborted) error.value = playlistError(err)
  } finally {
    if (!signal.aborted) loading.value = false
  }
}

watch(() => session.profile?.userid, () => {
  list.value = []
  creating.value = false
  load()
}, { immediate: true })
onUnmounted(() => pending?.abort())
</script>

<style scoped>
.library {
  display: flex;
  flex-direction: column;
  height: 100%;
  box-sizing: border-box;
  padding: 24px clamp(16px, 3vw, 36px);
}
header { display: flex; align-items: center; margin-bottom: 12px; }
h1 { font-size: 21px; margin: 0 auto 0 0; }
.library-content { flex: 1; overflow: auto; padding: 2px 2px 100px; }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(146px, 1fr)); gap: 24px 18px; }
.card { color: var(--text-color); text-decoration: none; min-width: 0; }
.card:hover strong { color: var(--accent); }
.card img, .placeholder {
  display: grid;
  place-items: center;
  width: 100%;
  aspect-ratio: 1;
  object-fit: cover;
  border-radius: var(--radius-md);
  background: var(--accent-subtle);
  box-shadow: var(--shadow-sm);
}
.card strong {
  display: block;
  margin: 10px 0 4px;
  font-size: 14px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.card span { color: var(--text-color-secondary); font-size: 12px; }
.el-pagination { align-self: center; padding: 12px 0; }
@media (max-width: 620px) {
  header { flex-wrap: wrap; gap: 8px; }
  header h1 { font-size: 18px; }
  header .el-button { margin: 0; padding-inline: 12px; }
  .cards { grid-template-columns: repeat(2, minmax(0,1fr)); gap: 16px 12px; }
}
</style>
