<template>
  <section ref="panel" class="library">
    <LibraryFolders @added="reset" />
    <p v-if="!library.ready" class="empty" role="status">正在读取本地索引…</p>
    <template v-else-if="library.roots.length">
      <div class="tabs" aria-label="曲库视图">
        <button v-for="(label, key) in tabs" :key="key" :aria-pressed="view === key" @click="go(key)">{{ label }}</button>
      </div>
      <div v-if="detail" class="detail">
        <button class="square" title="返回" aria-label="返回上一级" @click="go(view)"><ChevronLeft /></button>
        <h2 class="hide_text">{{ detail }}</h2>
        <span v-if="route.query.by" class="hide_text">{{ route.query.by }}</span>
        <button v-if="list" class="square" title="重命名歌单" aria-label="重命名歌单" @click="editList(list)"><Pencil /></button>
        <button v-if="list" class="square" title="删除歌单" aria-label="删除歌单" @click="removeList(list)"><Trash2 /></button>
      </div>

      <div class="bar">
        <template v-if="selecting">
          <button class="pill" @click="allOrNone">{{ selected.size === results.length ? '取消全选' : '全选' }}</button>
          <span>已选 {{ selected.size }} 首</span>
          <button class="square" title="播放所选" aria-label="播放所选" :disabled="!selected.size" @click="play(chosen)"><Play /></button>
          <button class="square" title="加入队尾" aria-label="所选加入队尾" :disabled="!selected.size" @click="enqueue(chosen)"><ListEnd /></button>
          <button class="square" title="加入本地歌单" aria-label="所选加入本地歌单" :disabled="!selected.size" @click="addToList(chosen)"><ListPlus /></button>
          <button class="square" title="整理音乐" aria-label="整理音乐" :disabled="!selected.size || library.scanning" @click="organize(chosen, true)"><Wrench /></button>
          <button v-if="list" class="square" title="移出此歌单" aria-label="移出此歌单" :disabled="!selected.size" @click="drop(chosen)"><Minus /></button>
          <button class="pill" @click="endSelection">完成</button>
        </template>
        <template v-else>
          <button v-if="view === 'lists' && !list" class="pill primary" @click="editList()"><Plus />新建本地歌单</button>
          <template v-else>
            <button class="pill primary" :disabled="!results.length" aria-label="播放全部" @click="play(results)"><Play fill="currentColor" /><span>播放<span class="all">全部</span></span></button>
            <button class="square" title="随机播放" aria-label="随机播放本地音乐" :disabled="!results.length"
              @click="play(shuffled(results))"><Shuffle /></button>
            <button v-if="!grouping" class="square" title="批量选择" aria-label="批量选择" :disabled="!results.length"
              @click="selecting = true"><ListChecks /></button>
            <button class="organize" title="整理音乐" aria-label="整理音乐" :disabled="!results.length || library.scanning"
              @click="organize(results)"><Wrench :size="17" /><span>整理音乐</span></button>
            <button v-if="view === 'recent'" class="square" title="清空播放记录" aria-label="清空播放记录" @click="clearHistory"><Trash2 /></button>
            <span class="count">{{ grouping ? cards.length + (view === 'album' ? ' 张' : ' 位') : results.length + ' 首' }}</span>
            <div class="push"></div>
            <label v-if="!grouping" class="sort">
              <ArrowDownWideNarrow :size="17" />
              <select v-model="sort" aria-label="本地音乐排序">
                <option v-if="list" value="custom">歌单顺序</option>
                <option v-for="(label, key) in sorts" :key="key" :value="key">{{ label }}</option>
              </select>
            </label>
            <button class="square" title="筛选" aria-label="筛选" :aria-pressed="filterOpen || hasFilters" @click="filterOpen = !filterOpen"><SlidersHorizontal /></button>
          </template>
        </template>
      </div>
      <LibraryFilters v-if="filterOpen && (view !== 'lists' || list)" v-model="criteria" :formats="formats"
        :count="results.length" :enabled="hasFilters || !!library.query" @reset="resetFilters" />
      <button v-else-if="hasFilters" class="pill clear" @click="resetFilters">已筛选 {{ results.length }} 首 · 清除筛选</button>
      <div v-if="!count" class="empty">
        <SearchX v-if="library.query || hasFilters" :size="34" /><Music2 v-else :size="34" />
        <p>{{ emptyText }}</p>
        <button v-if="library.query || hasFilters" class="pill" @click="resetFilters">清空搜索和筛选</button>
      </div>
      <div v-else-if="grouping" class="groups" :class="{ round: view === 'artist' }">
        <button v-for="card in cards.slice(offset, offset + limit)" :key="card.id" :title="card.title" @click="open(card)">
          <span class="image">
            <LocalArt v-if="card.cover" :track-key="card.cover" />
            <span v-else class="placeholder"><ListMusic :size="44" /></span>
          </span>
          <strong class="hide_text">{{ card.title }}</strong>
          <small class="hide_text">{{ card.subtitle ? card.subtitle + ' · ' : '' }}{{ card.size }} 首</small>
        </button>
      </div>
      <LibraryTracks v-else :tracks="results.slice(offset, offset + limit)" :offset="offset" :selecting="selecting"
        :selected="selected" :list="!!list" @play="play(results, $event)" @toggle="toggle" @album="album"
        @artist="go('artist', { artist: artistName($event) })" @enqueue="enqueue" @add-list="addToList" @remove-list="drop"
        @cover="organize([$event], true, true)" @organize="organize([$event], true)" />
      <div v-if="count > limit" class="pages">
        <el-pagination background layout="prev, pager, next" :page-size="limit" :total="count"
          :pager-count="5" :current-page="page" @current-change="changePage" />
      </div>
    </template>
    <LibraryTools ref="tools" />

    <el-dialog v-model="editing" :title="renaming ? '重命名歌单' : adding.length ? '加入本地歌单' : '新建本地歌单'"
      width="min(420px, 94vw)" append-to-body class="local-dialog">
      <div v-if="adding.length && library.lists.length" class="choices">
        <button v-for="item in library.lists" :key="item.id" @click="save(item)"><ListMusic :size="20" />
          <span class="hide_text">{{ item.name }}</span><small>{{ item.keys.length }} 首</small>
        </button>
      </div>
      <form class="new" @submit.prevent="save()">
        <el-input v-model="name" aria-label="本地歌单名称" maxlength="50" :placeholder="renaming ? '歌单名称' : '新建本地歌单'" clearable />
        <button class="pill primary" :disabled="!name.trim()">{{ renaming ? '保存' : adding.length ? '创建并加入' : '创建' }}</button>
      </form>
    </el-dialog>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  ArrowDownWideNarrow, ChevronLeft, ListChecks, ListEnd, ListMusic, ListPlus, Minus, Music2, Pencil,
  Play, Plus, SearchX, Shuffle, SlidersHorizontal, Trash2, Wrench,
} from '@lucide/vue'
import { usePlayerStore } from '@/stores/player'
import { useLocalLibrary } from '@/stores/local'
import type { LocalList, LocalTrack } from './types'
import { albumArtist, albumName, artistName, collections, orderTracks, shuffled, sorts, type Ordering } from './catalog'
import { filterTracks, initialCriteria } from './filters'
import LibraryFilters from './LibraryFilters.vue'
import LibraryFolders from './LibraryFolders.vue'
import LibraryTracks from './LibraryTracks.vue'
import LibraryTools from './LibraryTools.vue'
import LocalArt from './LocalArt.vue'
import './library.css'

const library = useLocalLibrary()
const player = usePlayerStore()
const route = useRoute()
const router = useRouter()
const panel = ref<HTMLElement>()
const tools = ref<InstanceType<typeof LibraryTools>>()
onMounted(library.restore)

const tabs = { songs: '全部歌曲', album: '专辑', artist: '歌手', favorites: '收藏', recent: '最近播放', lists: '本地歌单' }
type Tab = keyof typeof tabs
const list = computed(() => library.lists.find(item => item.id === route.query.list))
const view = computed<Tab>(() => {
  if (route.query.artist) return 'artist'
  if (route.query.album) return 'album'
  if (route.query.list) return 'lists'
  const value = String(route.query.view || '')
  return Object.prototype.hasOwnProperty.call(tabs, value) ? value as Tab : 'songs'
})
const detail = computed(() => String(list.value?.name || route.query.album || route.query.artist || ''))
const grouping = computed(() => !detail.value && ['album', 'artist', 'lists'].includes(view.value))

const criteria = ref(initialCriteria())
const filterOpen = ref(false)
const sort = ref<Ordering | 'custom'>('title')
const hasFilters = computed(() => !!(criteria.value.root || criteria.value.format || criteria.value.tag || criteria.value.rules.length))
const formats = computed(() => [...new Set(library.tracks.map(t => t.format))].sort())
function resetFilters() {
  criteria.value = initialCriteria()
  library.query = ''
}
function go(tab: Tab, detail?: Record<string, string>) {
  router.push({ path: '/local', query: detail || (tab === 'songs' ? {} : { view: tab }) })
}
function reset() {
  resetFilters()
  go('songs')
}
function album(track: LocalTrack) { go('album', { album: albumName(track), by: albumArtist(track) }) }

const base = computed(() => {
  if (list.value) return list.value.keys.map(key => library.byKey.get(key)).filter((t): t is LocalTrack => !!t)
  const items = library.tracks
  if (view.value === 'favorites') return items.filter(t => library.isFavorite(t.key))
  if (view.value === 'recent') return items.filter(t => library.history[t.key])
  if (route.query.artist) return items.filter(t => artistName(t) === route.query.artist)
  if (route.query.album) return items.filter(t => albumName(t) === route.query.album && (!route.query.by || albumArtist(t) === route.query.by))
  return items
})
const filtered = computed(() => filterTracks(base.value, library.query, criteria.value, library))
const results = computed(() => sort.value === 'custom' ? filtered.value :
  orderTracks(filtered.value, sort.value, ['last', 'count'].includes(sort.value) ? library.history : {}))
interface Card { id: string; title: string; subtitle: string; cover?: string; size: number }
const cards = computed<Card[]>(() => {
  if (view.value === 'lists') {
    return library.lists.filter(l => l.name.toLowerCase().includes(library.query.trim().toLowerCase())).map(item => ({
      title: item.name, subtitle: '', id: item.id, size: item.keys.length,
      cover: item.keys.find(key => library.byKey.get(key)?.hasCover) || item.keys[0],
    }))
  }
  return collections(filtered.value, view.value === 'album' ? 'album' : 'artist').map(({ id, title, subtitle, items }) => ({
    id, title, subtitle, size: items.length, cover: (items.find(t => t.hasCover) || items[0]).key,
  }))
})
function open(card: Card) {
  if (view.value === 'lists') go('lists', { list: card.id })
  else if (view.value === 'album') go('album', { album: card.title, by: card.subtitle })
  else go('artist', { artist: card.title })
}
const count = computed(() => grouping.value ? cards.value.length : results.value.length)
const emptyText = computed(() => {
  if (library.query || hasFilters.value) return '没有符合条件的结果'
  if (view.value === 'recent') return '播放过的本地歌曲会出现在这里'
  if (view.value === 'favorites') return '点歌曲旁的心形图标，收藏喜欢的音乐'
  if (list.value) return '歌单还没有歌曲，可在全部歌曲中批量选择并加入'
  if (view.value === 'lists') return '创建本地歌单，按自己的方式整理音乐'
  return '暂无歌曲。添加文件后，打开文件夹管理重新扫描。'
})

const limit = 60
const page = ref(1)
const offset = computed(() => (page.value - 1) * limit)
function changePage(value: number) {
  page.value = value
  panel.value?.scrollTo(0, 0)
}
const selecting = ref(false)
const selected = ref(new Set<string>())
const chosen = computed(() => results.value.filter(t => selected.value.has(t.key)))
function toggle(key: string) {
  if (selected.value.has(key)) selected.value.delete(key)
  else selected.value.add(key)
}
function allOrNone() {
  selected.value = new Set(selected.value.size === results.value.length ? [] : results.value.map(t => t.key))
}
function endSelection() {
  selecting.value = false
  selected.value.clear()
}
function organize(items: LocalTrack[], selected = false, single = false) {
  tools.value?.show(items, selected, single)
  endSelection()
}
watch(() => route.fullPath, () => {
  resetFilters()
  filterOpen.value = false
  sort.value = route.query.list ? 'custom' : view.value === 'recent' ? 'last' : view.value === 'album' ? 'album' : 'title'
  changePage(1)
  endSelection()
}, { immediate: true })
watch([() => library.query, criteria, sort], () => {
  endSelection()
  changePage(1)
}, { deep: true })
watch(count, value => {
  if (offset.value >= value) page.value = Math.max(1, Math.ceil(value / limit))
  if (!value) endSelection()
  else if (selecting.value) selected.value = new Set(chosen.value.map(track => track.key))
})
watch(() => library.roots, () => {
  if (!library.byId.has(criteria.value.root)) criteria.value.root = ''
  if (!formats.value.includes(criteria.value.format)) criteria.value.format = ''
})

function play(items: LocalTrack[], start?: LocalTrack) {
  const available = items.filter(track => !library.locked.has(track.rootId))
  if (!available.length || start && library.locked.has(start.rootId)) return ElMessage.warning('请先重新授权文件夹')
  if (available.length < items.length) ElMessage.info('已跳过需要重新授权的文件夹')
  player.listen_all(available.map(library.asSong), start ? available.findIndex(t => t.key === start.key) : 0)
  endSelection()
}
function enqueue(items: LocalTrack[]) {
  const added = player.enqueue(items.map(library.asSong))
  ElMessage.success(added ? '已加入队尾，共 ' + added + ' 首' : '歌曲已在播放列表中')
  endSelection()
}

const editing = ref(false)
const name = ref('')
const adding = shallowRef<string[]>([])
const renaming = shallowRef<LocalList>()
function editList(target?: LocalList) {
  adding.value = []
  renaming.value = target
  name.value = target?.name || ''
  editing.value = true
}
function addToList(items: LocalTrack[]) {
  editList()
  adding.value = items.map(t => t.key)
}
function save(target?: LocalList) {
  const title = target?.name ?? name.value.trim()
  if (library.lists.some(l => l.name === title && l.id !== (target ?? renaming.value)?.id)) return ElMessage.warning('已有同名本地歌单')
  const keys = target ? [...target.keys, ...adding.value] : renaming.value?.keys || adding.value
  library.saveList(title, keys, (target ?? renaming.value)?.id)
  editing.value = false
  endSelection()
  ElMessage.success(adding.value.length ? '已加入本地歌单' : '本地歌单已保存')
}
function drop(items: LocalTrack[]) {
  const target = list.value
  if (!target) return
  const keys = new Set(items.map(t => t.key))
  library.saveList(target.name, target.keys.filter(k => !keys.has(k)), target.id)
  endSelection()
}
async function removeList(target: LocalList) {
  if (!await ElMessageBox.confirm('只删除本地歌单，保留曲库和原文件。', '删除歌单', { confirmButtonText: '删除', cancelButtonText: '取消' }).catch(() => false)) return
  library.deleteList(target.id)
  go('lists')
}
async function clearHistory() {
  if (await ElMessageBox.confirm('清空本地播放记录和播放次数？', '清空播放记录', { confirmButtonText: '清空', cancelButtonText: '取消' }).catch(() => false)) library.clearHistory()
}
</script>
