<template>
  <section ref="panel" class="results">
    <h1>“{{ keyword }}” 的搜索结果</h1>
    <nav aria-label="搜索分类">
      <router-link v-for="tab in tabs" :key="tab.key" :to="target(tab.key)">{{ tab.label }}</router-link>
    </nav>
    <div v-loading="loading" class="content">
      <el-empty v-if="failed" description="搜索失败，请稍后重试">
        <el-button @click="refresh++">重试</el-button>
      </el-empty>
      <el-empty v-else-if="empty && !loading" description="没有找到相关结果" />
      <template v-else>
        <section v-if="songs.length">
          <header v-if="kind === 'all'"><h2>单曲</h2><router-link :to="target('song')">{{ more.song }} ›</router-link></header>
          <SongTable :list="songs" />
        </section>
        <section v-for="group in groups" :key="group.key">
          <header v-if="kind === 'all'">
            <h2>{{ group.label }}</h2>
            <router-link :to="target(group.key)">{{ more[group.key] }} ›</router-link>
          </header>
          <div class="grid">
            <router-link v-for="row in group.items" :key="row.id" :to="{ path: group.path, query: { id: row.id } }">
              <img :src="row.cover" loading="lazy" :class="{ round: group.key === 'artist' }" alt="" />
              <strong>{{ row.name }}</strong>
              <small v-if="row.info">{{ row.info }}</small>
            </router-link>
          </div>
        </section>
      </template>
    </div>
    <el-pagination v-if="kind !== 'all' && total > 30" :current-page="page" :page-size="30"
      layout="prev, pager, next" :pager-count="5" :total="total" background
      @current-change="(value: number) => router.push(target(kind, value))" />
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import api from '@/utils/request'
import type { SearchResults } from '../../../shared/contracts'
import SongTable from './display/SongTable.vue'

const tabs = [
  { key: 'all', label: '综合' }, { key: 'song', label: '单曲' },
  { key: 'album', label: '专辑' }, { key: 'artist', label: '歌手' }, { key: 'list', label: '歌单' },
]
const route = useRoute()
const router = useRouter()
const panel = ref<HTMLElement>()
const kind = computed(() => String(route.params.kind))
const keyword = computed(() => String(route.query.key ?? '').trim())
const page = computed(() => Math.max(1, Math.trunc(Number(route.query.page)) || 1))
const results = ref<Partial<SearchResults>>({})
const total = ref(0)
const loading = ref(false)
const failed = ref(false)
const refresh = ref(0)

function target(tab: string, value = 1) {
  return { path: '/search/' + tab, query: { key: keyword.value, page: value } }
}

const songs = computed(() => results.value.songs ?? [])
const more = computed(() => results.value.moreText ?? {})
const groups = computed(() => [
  { key: 'album', label: '专辑', path: '/album', items: (results.value.albums ?? []).map(a =>
    ({ id: a.id, name: a.name, cover: a.cover_img, info: a.artist + ' · ' + a.count + ' 首' })) },
  { key: 'artist', label: '歌手', path: '/artist', items: (results.value.artists ?? []).map(a =>
    ({ id: a.id, name: a.name, cover: a.img, info: '' })) },
  { key: 'list', label: '歌单', path: '/playlist', items: (results.value.lists ?? []).map(p =>
    ({ id: p.id, name: p.name, cover: p.cover_img, info: p.creator + ' · ' + p.count + ' 首' })) },
].filter(group => group.items.length))
const empty = computed(() => !songs.value.length && !groups.value.length)

watch([kind, keyword, page, refresh], async ([tab, key, current], _, cleanup) => {
  results.value = {}
  failed.value = false
  loading.value = false
  if (!key || !tabs.some(item => item.key === tab)) return
  const controller = new AbortController()
  const { signal } = controller
  cleanup(() => controller.abort())
  panel.value?.scrollTo(0, 0)
  loading.value = true
  try {
    const endpoint = tab === 'all' ? '/api/search' : '/api/search/' + tab
    const { data } = await api.post<Partial<SearchResults> & { count?: number }>(endpoint, {
      key, offset: (current - 1) * 30,
    }, { signal })
    if (signal.aborted) return
    results.value = data
    total.value = data.count ?? 0
  } catch {
    if (!signal.aborted) failed.value = true
  } finally {
    if (!signal.aborted) loading.value = false
  }
}, { immediate: true })
</script>

<style scoped>
.results { height: 100%; overflow: auto; padding: 24px clamp(16px, 3vw, 36px) var(--scroll-tail); box-sizing: border-box; }
h1 { margin: 0 0 20px; font-size: 22px; overflow-wrap: anywhere; }
h2 { font-size: 18px; margin: 0; }
nav, header { display: flex; align-items: center; gap: 20px; }
nav { overflow: auto; border-bottom: 1px solid var(--bd-color); margin-bottom: 22px; }
a { color: var(--text-color-secondary); font-size: 14px; text-decoration: none; }
nav a { flex: none; padding-bottom: 12px; border-bottom: 2px solid transparent; }
nav a.router-link-active, a:hover, header a { color: var(--accent); }
nav a.router-link-active { border-color: currentColor; }
header { justify-content: space-between; margin-bottom: 16px; }
.content { min-height: 120px; }
section section { margin-bottom: 32px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(140px, 100%), 1fr)); gap: 18px; }
.grid a { display: grid; min-width: 0; align-content: start; gap: 6px; }
.grid img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: var(--radius-md); }
.grid .round { border-radius: 50%; }
strong, small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
strong { color: var(--text-color); }
.el-pagination { justify-content: center; }
</style>
