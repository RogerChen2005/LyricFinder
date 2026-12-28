<template>
  <div class="song-table-wrapper">
    <template v-if="compact">
      <div v-if="!list?.length" class="empty">暂无歌曲</div>
      <div v-for="row in list" :key="row.id" class="track">
        <button class="play" :aria-label="'播放 ' + row.title" @click="player.listen(row)">
          <img v-if="row.album.cover" :src="row.album.cover" alt="" loading="lazy" />
          <app-icon v-else name="play" />
        </button>
        <div class="info">
          <button class="hide_text" @click="player.listen(row)">{{ row.title }}</button>
          <div class="hide_text">
            <template v-for="(artist, i) in row.artists" :key="artist.id">
              <span v-if="i"> / </span>
              <router-link :to="{ path: '/artist', query: { id: artist.id } }">{{ artist.name }}</router-link>
            </template>
            <template v-if="row.album.name">
              · <router-link :to="{ path: '/album', query: { id: row.album.id } }">{{ row.album.name }}</router-link>
            </template>
          </div>
        </div>
        <LikeButton v-if="session.loggedIn" :id="row.id" />
        <button class="more" :aria-label="'更多操作 ' + row.title" @click="openMenu(row, $event)">
          <app-icon name="dots-horizontal-rounded" />
        </button>
      </div>
    </template>
    <el-table v-else :data="list" style="width: 100%" :row-style="{ cursor: 'pointer' }"
      empty-text="暂无歌曲" @row-dblclick="player.listen" @row-contextmenu="handleRightClick">
      <el-table-column type="index" width="50" />
      <el-table-column v-if="session.loggedIn" width="48" label="喜欢">
        <template #default="{ row }">
          <LikeButton :id="row.id" />
        </template>
      </el-table-column>
      <el-table-column prop="title" label="名称" min-width="170" />
      <el-table-column prop="artists" label="歌手" min-width="110">
        <template #default="{ row }">
          <div v-for="artist in row.artists" :key="artist.id">
            <router-link :to="{ path: '/artist', query: { id: artist.id } }">{{ artist.name }}</router-link>
          </div>
        </template>
      </el-table-column>
      <el-table-column prop="album" label="专辑" min-width="110">
        <template #default="{ row }">
          <router-link :to="{ path: '/album', query: { id: row.album.id } }">{{ row.album.name }}</router-link>
        </template>
      </el-table-column>
      <el-table-column fixed="right" label="操作" :width="editable ? 206 : 154">
        <template #default="{ row }">
          <div class="actions" @dblclick.stop>
            <button aria-label="播放" title="播放" @click="player.listen(row)"><app-icon name="play" size="18px" /></button>
            <button aria-label="添加到歌单" title="添加到歌单" @click="choose(row)"><app-icon name="list-plus" size="19px" /></button>
            <button v-if="editable" aria-label="移除" title="移除" @click="emit('remove', row)"><app-icon name="x" size="18px" /></button>
          </div>
        </template>
      </el-table-column>
    </el-table>
  </div>

  <Teleport to="body">
    <CRMenu ref="menu" v-model:visible="display">
      <template #content>
        <CRMenuCell v-for="option in options" :key="option.name" @click="run(option.handler)">
          <template #icon><app-icon size="20px" color="var(--text-color)" :name="option.icon" /></template>
          {{ option.name }}
        </CRMenuCell>
      </template>
    </CRMenu>
  </Teleport>
  <AddToPlaylist v-if="selected && session.loggedIn" :song="selected" :exclude="playlistId"
    @close="selected = undefined" />
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useMediaQuery } from '@/composables/useMediaQuery'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { useAppStore } from '@/stores'
import { usePlayerStore, type PlaylistItem } from '@/stores/player'
import { useSessionStore } from '@/stores/session'
import { useLikesStore } from '@/stores/likes'
import CRMenu from '../UI/CRMenu.vue'
import CRMenuCell from '../UI/CRMenuCell.vue'
import LikeButton from './LikeButton.vue'
import AddToPlaylist from './AddToPlaylist.vue'

const props = defineProps<{ list?: PlaylistItem[]; editable?: boolean; playlistId?: number }>()
const emit = defineEmits<{ remove: [item: PlaylistItem] }>()
const store = useAppStore()
const player = usePlayerStore()
const session = useSessionStore()
const likes = useLikesStore()
const router = useRouter()

const compact = useMediaQuery('(max-width: 1030px)')
watch(compact, () => { display.value = false })
const display = ref(false)
const menu = ref<InstanceType<typeof CRMenu>>()
const contextSong = ref<PlaylistItem>()
const selected = ref<PlaylistItem>()

const options = computed(() => [
  { name: '播放', icon: 'play', handler: player.listen },
  { name: '下一首播放', icon: 'list-plus', handler: player.next },
  { name: '添加到歌单', icon: 'playlist', handler: choose },
  { name: '下载', icon: 'download', handler: (song: PlaylistItem) => store.queue?.add(song) },
  ...(props.editable ? [{ name: '移除', icon: 'x', handler: (song: PlaylistItem) => emit('remove', song) }] : []),
])

function choose(song: PlaylistItem) {
  if (!session.loggedIn) {
    ElMessage.info('请先登录网易云音乐，再添加到歌单')
    router.push('/login')
    return
  }
  selected.value = song
}

function handleRightClick(row: PlaylistItem, _col: unknown, e: MouseEvent) {
  e.preventDefault()
  showMenu(row, e.clientX, e.clientY)
}

function openMenu(row: PlaylistItem, e: MouseEvent) {
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  showMenu(row, rect.right, rect.bottom)
}

function showMenu(row: PlaylistItem, x: number, y: number) {
  display.value = true
  contextSong.value = row
  menu.value?.handleOpen(x, y)
}

function run(handler: (item: PlaylistItem) => void) {
  display.value = false
  if (contextSong.value) handler(contextSong.value)
}

watch(() => session.profile?.userid, () => {
  selected.value = undefined
  likes.load()
}, { immediate: true })
</script>

<style scoped>
.song-table-wrapper {
  border: 1px solid var(--bd-color);
  border-radius: var(--radius-md);
  overflow: hidden;
}
a { font-size: 13px; color: var(--text-color-secondary); text-decoration: none; }
a:hover { color: var(--accent); }
.actions { display: flex; gap: 8px; align-items: center; }
.actions button {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 50%;
  padding: 0;
  background: transparent;
  color: var(--text-color-secondary);
  cursor: pointer;
}
.actions button:hover { color: var(--text-color); background: var(--glass-selected); }
.track { display: flex; align-items: center; padding: 9px 2px 9px 12px; }
.track + .track { border-top: 1px solid var(--bd-color); }
.track button { border: 0; padding: 0; cursor: pointer; background: transparent; color: inherit; }
.track .play, .track .more { display: grid; place-items: center; width: 44px; height: 44px; flex: none; }
.track .play { border-radius: 11px; color: var(--accent); background: var(--accent-subtle); overflow: hidden; }
.play img { width: 100%; height: 100%; object-fit: cover; }
.track .more { color: var(--text-color-secondary); }
.info { flex: 1; min-width: 0; padding-left: 10px; color: var(--text-color-secondary); font-size: 12px; }
.info button { display: block; max-width: 100%; color: var(--text-color); font-size: 15px; font-weight: 550; margin-bottom: 2px; }
.info a { font-size: inherit; }
.empty { text-align: center; padding: 20px; color: var(--text-color-secondary); }
</style>
