<template>
  <section v-loading="loading || busy" class="playlist">
    <el-empty v-if="error" :description="error">
      <el-button @click="load(page)">重试</el-button>
    </el-empty>
    <template v-else-if="item">
      <main>
        <header>
          <img v-if="item.cover_img" :src="item.cover_img" alt="" />
          <div v-else class="placeholder"><app-icon name="music" size="lg" color="var(--accent)" /></div>
          <div class="meta">
            <span>{{ item.special ? '内置歌单 · 只读' : item.owned ? '我创建的歌单' : '歌单' }}</span>
            <h1>{{ item.name }}</h1>
            <p>{{ item.creator ? item.creator + ' · ' : '' }}共 {{ item.count }} 首</p>
            <p v-if="item.description" class="description">{{ item.description }}</p>
            <div class="actions">
              <el-button type="primary" :disabled="!songs.length" @click="player.listen_all(songs)">
                {{ item.count > pageSize ? '播放本页' : '播放全部' }}
              </el-button>
              <template v-if="editable">
                <el-button @click="renaming = true">重命名</el-button>
                <el-button type="danger" plain @click="removePlaylist">删除歌单</el-button>
              </template>
              <el-button v-else-if="!item.owned" @click="subscribe">
                {{ item.subscribed ? '取消收藏' : '收藏歌单' }}
              </el-button>
            </div>
          </div>
        </header>
        <el-empty v-if="!item.count && editable" description="搜索歌曲后，点击「添加到歌单」即可加入这里" />
        <SongTable v-else :list="songs" :editable="editable" :playlist-id="item.id" @remove="removeSong" />
      </main>
      <el-pagination :current-page="page" :page-size="pageSize" :total="item.count" :disabled="loading || busy"
        background hide-on-single-page :pager-count="5" layout="prev, pager, next" @current-change="(n: number) => load(n, false)" />
      <PlaylistNameDialog v-if="renaming" :playlist="item" @close="renaming = false" @saved="load(page)" />
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { usePlayerStore, type PlaylistItem } from '@/stores/player'
import { useSessionStore } from '@/stores/session'
import { pageSize, playlistError, playlists, type PlaylistDetail } from '@/services/playlist.service'
import SongTable from './SongTable.vue'
import PlaylistNameDialog from './PlaylistNameDialog.vue'

const player = usePlayerStore()
const session = useSessionStore()
const route = useRoute()
const router = useRouter()
const id = computed(() => Number(route.query.id))
const item = ref<PlaylistDetail>()
const editable = computed(() => !!item.value?.owned && !item.value.special)
const songs = ref<PlaylistItem[]>([])
const page = ref(1)
const loading = ref(false)
const busy = ref(false)
const renaming = ref(false)
const error = ref('')
let pending: AbortController | undefined

async function load(target: number, refresh = true) {
  pending?.abort()
  if (!Number.isSafeInteger(id.value) || id.value <= 0) {
    error.value = '歌单编号无效'
    loading.value = false
    return
  }
  pending = new AbortController()
  const { signal } = pending
  loading.value = true
  error.value = ''
  try {
    const info = !refresh && item.value ? item.value : await playlists.detail(id.value, signal)
    if (signal.aborted) return
    const next = Math.max(1, Math.min(target, Math.ceil(info.count / pageSize)))
    const rows = info.count ? await playlists.songs(info.id, next, signal) : []
    if (signal.aborted) return
    item.value = info
    songs.value = rows
    page.value = next
  } catch (err) {
    if (!signal.aborted) error.value = playlistError(err)
  } finally {
    if (!signal.aborted) loading.value = false
  }
}

async function mutate(action: (info: PlaylistDetail) => Promise<void>) {
  if (busy.value || loading.value || !item.value) return
  if (!session.loggedIn) {
    ElMessage.info('请先登录网易云音乐')
    router.push('/login')
    return
  }
  busy.value = true
  try {
    await action(item.value)
  } catch (err) {
    ElMessage.error(playlistError(err))
  } finally {
    busy.value = false
  }
}

function confirm(message: string, title: string, confirmButtonText: string) {
  return ElMessageBox.confirm(message, title, {
    type: 'warning', confirmButtonText, cancelButtonText: '取消',
  }).then(() => true, () => false)
}

function removePlaylist() {
  return mutate(async info => {
    if (!await confirm('确认删除《' + info.name + '》？该操作会同步至网易云音乐。', '删除歌单', '确认删除')) return
    if (info !== item.value) return
    await playlists.delete(info.id)
    ElMessage.success('已删除歌单')
    if (info === item.value) await router.replace('/list')
  })
}

function removeSong(song: PlaylistItem) {
  return mutate(async info => {
    if (!await confirm('从《' + info.name + '》中移除《' + song.title + '》？', '移除歌曲', '确认移除')) return
    if (info !== item.value) return
    await playlists.track(info.id, song.id, 'remove')
    ElMessage.success('已移除歌曲')
    if (info === item.value) await load(page.value)
  })
}

function subscribe() {
  return mutate(async info => {
    const subscribed = !info.subscribed
    await playlists.subscribe(info.id, subscribed)
    info.subscribed = subscribed
    ElMessage.success(subscribed ? '已收藏歌单' : '已取消收藏')
  })
}

watch([id, () => session.profile?.userid], () => {
  item.value = undefined
  songs.value = []
  page.value = 1
  renaming.value = false
  load(1)
}, { immediate: true })
onUnmounted(() => {
  pending?.abort()
  item.value = undefined
})
</script>

<style scoped>
.playlist { height: 100%; overflow: auto; box-sizing: border-box; padding-bottom: var(--scroll-tail); }
main { padding: 24px clamp(16px, 3vw, 36px); }
header { display: flex; align-items: center; flex-wrap: wrap; gap: 24px; margin-bottom: 24px; }
header img, .placeholder {
  display: grid;
  place-items: center;
  width: clamp(100px, 16vw, 180px);
  aspect-ratio: 1;
  background: var(--accent-subtle);
  object-fit: cover;
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-md);
}
.meta { flex: 1 1 250px; min-width: 0; overflow-wrap: anywhere; }
.meta span { font-size: 12px; font-weight: 600; color: var(--accent); }
h1 { margin: 6px 0; font-weight: 700; font-size: clamp(20px, 3vw, 28px); }
p { margin: 4px 0; font-size: 13px; line-height: 1.5; color: var(--text-color-secondary); }
.description { max-height: 4.5em; overflow-y: auto; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
.actions .el-button { margin: 0; }
.el-pagination { justify-content: center; padding: 12px 0; }
@media (max-width: 620px) {
  main { padding: 18px 12px; }
  header { gap: 4px 14px; margin-bottom: 18px; display: grid; grid-template-columns: 84px minmax(0, 1fr); }
  header img, .placeholder { width: 84px; grid-row: 1 / 4; }
  .meta { display: contents; }
  .meta span, h1, p { margin: 0; }
  .description, .actions { grid-column: 1 / -1; }
  .actions { margin-top: 10px; }
}
</style>
