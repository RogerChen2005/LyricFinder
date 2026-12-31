<template>
  <section ref="panel" class="library" @scroll.passive="schedule">
    <LibraryFolders :root-id="rootId" @added="reset" />
    <p v-if="!library.ready" class="empty" role="status">正在读取本地索引…</p>
    <template v-else-if="library.roots.length">
      <div class="tabs" aria-label="曲库视图">
        <button v-for="(label, key) in tabs" :key="key" :aria-pressed="view === key" @click="go(key)">{{ label }}</button>
      </div>
      <div v-if="detail" class="detail">
        <button class="square" title="返回" aria-label="返回上一级" @click="back"><ChevronLeft /></button>
        <div v-if="portrait" class="portrait" :class="{ round: view === 'artist' }">
          <LocalArt :track-key="portrait.key" />
        </div>
        <div class="detail-summary">
          <h2 class="hide_text">{{ detail }}</h2>
          <button v-if="location.by" class="hide_text" @click="go('artist', { artist: location.by })">{{ location.by }}</button>
          <span class="hide_text">{{ description }}</span>
        </div>
        <button v-if="list && owned" class="square" title="重命名歌单" aria-label="重命名歌单" @click="editList(list)"><Pencil /></button>
        <button v-if="list && owned" class="square" title="删除歌单" aria-label="删除歌单" @click="removeList(list)"><Trash2 /></button>
      </div>
      <div v-if="albums.length" class="artist-albums" aria-label="歌手的专辑">
        <button v-for="item in albums" :key="item.id" :title="item.title"
          @click="go('album', { album: item.title, by: item.subtitle })">
          <span class="thumb"><LocalArt :track-key="item.cover" /></span>
          <span class="hide_text">{{ item.title }}</span>
        </button>
      </div>
      <nav v-if="view === 'folder'" class="crumbs" aria-label="文件夹路径">
        <button v-if="path || (!rootId && branch)" class="square" aria-label="返回上一级" @click="parentFolder"><ChevronLeft /></button>
        <button v-if="!rootId" @click="go('folder')">全部音乐</button>
        <template v-if="branch">
          <ChevronRight v-if="!rootId" :size="15" />
          <button @click="folder(branch, '')">{{ library.names.get(branch) }}</button>
          <template v-for="(part, i) in parts" :key="i">
            <ChevronRight :size="15" />
            <button @click="folder(branch, parts.slice(0, i + 1).join('/'))">{{ part }}</button>
          </template>
        </template>
      </nav>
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
            <button class="pill primary play-all" :disabled="!results.length" aria-label="播放全部" @click="play(results)"><Play fill="currentColor" /><span>播放<span class="all">全部</span></span></button>
            <button class="square" title="随机播放" aria-label="随机播放本地音乐" :disabled="!results.length"
              @click="play(shuffled(results))"><Shuffle /></button>
            <button v-if="!grouping" class="square" title="批量选择" aria-label="批量选择" :disabled="!results.length"
              @click="selecting = true"><ListChecks /></button>
            <button class="organize" title="整理音乐" aria-label="整理音乐" :disabled="!results.length || library.scanning"
              @click="organize(results)"><Wrench :size="17" /><span>整理音乐</span></button>
            <button v-if="view === 'recent'" class="square" title="清空播放记录" aria-label="清空播放记录" @click="clearHistory"><Trash2 /></button>
            <span class="count">{{ grouping ? cards.length + (view === 'album' ? ' 张' : view === 'artist' ? ' 位' : ' 组') : results.length + ' 首' }}</span>
            <div class="push"></div>
            <label v-if="!grouping" class="sort">
              <ArrowDownWideNarrow :size="17" />
              <select v-model="sort" aria-label="本地音乐排序">
                <option v-if="list" value="custom">歌单顺序</option>
                <option v-for="(label, key) in sorts" :key="key" :value="key">{{ label }}</option>
              </select>
            </label>
            <template v-if="!grouping">
              <button class="square" :title="wall ? '列表视图' : '封面墙'" :aria-label="wall ? '列表视图' : '封面墙'" @click="wall = !wall">
                <List v-if="wall" /><LayoutGrid v-else />
              </button>
              <button v-if="!wall" class="square" title="自定义列" aria-label="自定义列" @click="columnOpen = true"><Columns3 /></button>
            </template>
            <button class="square" title="筛选" aria-label="筛选" :aria-pressed="filterOpen || hasFilters" @click="filterOpen = !filterOpen"><SlidersHorizontal /></button>
          </template>
        </template>
      </div>
      <LibraryFilters v-if="filterOpen && (view !== 'lists' || list)" v-model="criteria" :formats="formats" :root-id="rootId"
        :count="results.length" :enabled="hasFilters || !!library.query" @reset="resetFilters" />
      <button v-else-if="hasFilters" class="pill clear" @click="resetFilters">已筛选 {{ results.length }} 首 · 清除筛选</button>
      <div v-if="folders.length" class="folder-cards">
        <button v-for="item in folders" :key="item.id" :title="item.title" :aria-label="'打开文件夹 ' + item.title"
          @click="folder(item.root, item.path)">
          <Folder :size="23" /><span class="hide_text">{{ item.title }}</span><small>{{ item.size }} 首</small>
        </button>
      </div>
      <div v-if="!count && !folders.length" class="empty">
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
      <LibraryTracks v-else-if="count" :key="rootId" :wall="wall" :columns="columns" :tracks="results.slice(offset, offset + limit)" :offset="offset" :selecting="selecting"
        :selected="selected" :list="!!list" @play="play(results, $event)" @toggle="toggle" @album="album"
        @artist="go('artist', { artist: artistName($event) })" @enqueue="enqueue" @add-list="addToList" @remove-list="drop"
        @cover="organize([$event], true, true)" @organize="organize([$event], true)" />
      <div v-if="count > limit" class="pages">
        <el-pagination background layout="prev, pager, next" :page-size="limit" :total="count"
          :pager-count="5" :current-page="page" @current-change="changePage" />
      </div>
    </template>
    <LibraryTools ref="tools" />

    <el-dialog v-model="columnOpen" title="自定义列" width="min(420px, 94vw)" append-to-body class="local-dialog">
      <div class="column-options">
        <label v-for="(label, key) in columnLabels" :key="key">
          <input v-model="columns" type="checkbox" :value="key" :aria-label="'显示' + label" />{{ label }}
        </label>
      </div>
      <template #footer>
        <button class="pill" @click="columns = [...defaultColumns]">恢复默认列</button>
        <button class="pill primary" @click="columnOpen = false">完成</button>
      </template>
    </el-dialog>
    <el-dialog v-model="editing" :title="renaming ? '重命名歌单' : adding.length ? '加入本地歌单' : '新建本地歌单'"
      width="min(420px, 94vw)" append-to-body class="local-dialog">
      <div v-if="adding.length && lists.length" class="choices">
        <button v-for="item in lists" :key="item.id" @click="save(item)"><ListMusic :size="20" />
          <span class="hide_text">{{ item.name }}</span><small>{{ scoped(item).keys.length }} 首</small>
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
import { useLibraryView } from './use-library-view'
import { listScope, tabs } from './view-memory'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  ArrowDownWideNarrow, ChevronLeft, ChevronRight, Columns3, Folder, LayoutGrid, List, ListChecks, ListEnd, ListMusic, ListPlus, Minus, Music2, Pencil,
  Play, Plus, SearchX, Shuffle, SlidersHorizontal, Trash2, Wrench,
} from '@lucide/vue'
import { usePlayerStore } from '@/stores/player'
import { useLocalLibrary } from '@/stores/local'
import type { LocalList, LocalTrack } from './types'
import { browseFolders, albumArtist, albumName, artistName, collections, groupNames, lengthText, columnLabels, defaultColumns, orderTracks, shuffled, sorts, type Group } from './catalog'
import { filterTracks, initialCriteria } from './filters'
import LibraryFilters from './LibraryFilters.vue'
import LibraryFolders from './LibraryFolders.vue'
import LibraryTracks from './LibraryTracks.vue'
import LibraryTools from './LibraryTools.vue'
import LocalArt from './LocalArt.vue'
import './library.css'

const library = useLocalLibrary()
const player = usePlayerStore()
const panel = ref<HTMLElement>()
const tools = ref<InstanceType<typeof LibraryTools>>()
onMounted(library.restore)

const editing = ref(false)
const selecting = ref(false)
const selected = ref(new Set<string>())
const filterOpen = ref(false)
const columnOpen = ref(false)
const { rootId, location, view, page, criteria, sort, columns, wall, go, back, reset, resetFilters, changePage, schedule } =
  useLibraryView(panel, () => {
    endSelection()
    editing.value = columnOpen.value = filterOpen.value = false
  })
const tracks = computed(() => rootId.value ? library.byId.get(rootId.value)?.tracks ?? [] : library.tracks)
const scoped = (item: LocalList) => listScope(item, rootId.value, library.byKey)
const lists = computed(() => library.lists.filter(item => scoped(item).visible))
const list = computed(() => lists.value.find(item => item.id === location.value.list))
const owned = computed(() => !!list.value && scoped(list.value).owned)
const group = computed(() => (['album', 'artist', 'genre', 'decade'] as string[]).includes(view.value) ? view.value as Group : undefined)
const detail = computed(() => list.value?.name || (group.value && location.value[group.value]) || '')
const grouping = computed(() => !detail.value && (!!group.value || view.value === 'lists'))
const hasFilters = computed(() => !!(criteria.value.root || criteria.value.format || criteria.value.tag || criteria.value.rules.length))
const formats = computed(() => [...new Set(tracks.value.map(t => t.format))].sort())
function album(track: LocalTrack) { go('album', { album: albumName(track), by: albumArtist(track) }) }

const base = computed(() => {
  if (list.value) return scoped(list.value).keys.map(key => library.byKey.get(key)).filter((t): t is LocalTrack => !!t)
  const items = tracks.value
  if (view.value === 'favorites') return items.filter(t => library.isFavorite(t.key))
  if (view.value === 'recent') return items.filter(t => library.history[t.key])
  const kind = group.value
  if (kind && detail.value) return items.filter(t => groupNames(t, kind).includes(detail.value)
    && (kind !== 'album' || !location.value.by || albumArtist(t) === location.value.by))
  return items
})
const cover = (items: LocalTrack[]) => items.find(t => t.hasCover) || items[0]
const portrait = computed(() => cover(base.value))
const description = computed(() => [
  view.value === 'album' && base.value[0]?.year, view.value === 'album' && base.value[0]?.genre,
  base.value.length + ' 首', lengthText(base.value),
].filter(Boolean).join(' · '))
const albums = computed(() => view.value === 'artist' && detail.value ? collections(base.value, 'album')
  .map(item => ({ ...item, cover: cover(item.items).key })) : [])
const filtered = computed(() => filterTracks(base.value, library.query, criteria.value, library))
const branch = computed(() => rootId.value || location.value.branch || '')
const path = computed(() => branch.value && location.value.dir || '')
const parts = computed(() => path.value ? path.value.split('/') : [])
const directory = computed(() => browseFolders(filtered.value, library.names, branch.value, path.value))
const folders = computed(() => view.value === 'folder' ? directory.value.folders : [])
function folder(id: string, dir: string) {
  const query: Record<string, string> = {}
  if (!rootId.value) query.branch = id
  if (dir) query.dir = dir
  go('folder', query)
}
function parentFolder() {
  if (path.value) folder(branch.value, parts.value.slice(0, -1).join('/'))
  else go('folder', {})
}
const results = computed(() => {
  const items = view.value === 'folder' ? directory.value.files : filtered.value
  return sort.value === 'custom' ? items :
    orderTracks(items, sort.value, ['last', 'count'].includes(sort.value) ? library.history : {})
})
interface Card { id: string; title: string; subtitle: string; cover?: string; size: number }
const cards = computed<Card[]>(() => {
  if (view.value === 'lists') {
    return lists.value.filter(l => l.name.toLowerCase().includes(library.query.trim().toLowerCase())).map(item => {
      const { keys } = scoped(item)
      return { title: item.name, subtitle: '', id: item.id, size: keys.length,
        cover: keys.find(key => library.byKey.get(key)?.hasCover) || keys[0] }
    })
  }
  return group.value ? collections(filtered.value, group.value).map(({ id, title, subtitle, items }) => ({
    id, title, subtitle, size: items.length, cover: cover(items).key,
  })) : []
})
function open(card: Card) {
  if (view.value === 'lists') go('lists', { list: card.id })
  else if (view.value === 'album') go('album', { album: card.title, by: card.subtitle })
  else go(view.value, { [view.value]: card.title })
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
const offset = computed(() => (page.value - 1) * limit)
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
watch([() => library.query, criteria, sort], endSelection, { deep: true })
// A rescan can replace selected tracks without changing the result count.
watch([count, page, () => selecting.value && results.value], ([value]) => {
  if (offset.value >= value) page.value = Math.max(1, Math.ceil(value / limit))
  if (!value) endSelection()
  else if (selecting.value) selected.value = new Set(chosen.value.map(track => track.key))
}, { immediate: true })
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
  library.saveList(title, keys, (target ?? renaming.value)?.id, rootId.value || undefined)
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
  if (!owned.value || !await ElMessageBox.confirm('只删除本地歌单，保留曲库和原文件。', '删除歌单', { confirmButtonText: '删除', cancelButtonText: '取消' }).catch(() => false)) return
  if (!owned.value || list.value?.id !== target.id) return
  library.deleteList(target.id)
  go('lists')
}
async function clearHistory() {
  const id = rootId.value
  if (await ElMessageBox.confirm(id ? '清空当前音乐库的播放记录和播放次数？' : '清空本地播放记录和播放次数？', '清空播放记录', { confirmButtonText: '清空', cancelButtonText: '取消' }).catch(() => false)) library.clearHistory(id || undefined)
}
</script>
