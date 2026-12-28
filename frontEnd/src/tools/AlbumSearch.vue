<template>
  <form class="query" @submit.prevent="search()">
    <Search :size="17" aria-hidden="true" />
    <input v-model="query" type="search" maxlength="200" placeholder="专辑名或歌手" aria-label="专辑名或歌手" />
    <button :disabled="!query.trim() || busy || pending">{{ pending ? '搜索中' : '搜索' }}</button>
  </form>
  <p v-if="error" role="alert">{{ error }}</p>
  <p v-else-if="!searched">仅在点击搜索后发送关键词。</p>
  <p v-else-if="!pending && !results.length" role="status">没有找到专辑，试试其他关键词。</p>
  <div v-if="results.length" class="albums" aria-label="专辑搜索结果">
    <button v-for="item in results" :key="item.id" type="button" :disabled="busy || pending"
      :aria-pressed="selected === item.id" @click="$emit('select', item)">
      <img v-if="item.cover_img" :src="thumbnail(item.cover_img)" alt="" loading="lazy" referrerpolicy="no-referrer" />
      <Disc3 v-else :size="30" />
      <span>{{ item.name }}<small>{{ item.artist }}</small></span>
      <Check v-if="selected === item.id" :size="17" />
    </button>
  </div>
</template>

<script setup lang="ts">
import { ref, onBeforeUnmount } from 'vue'
import { Check, Disc3, Search } from '@lucide/vue'
import type { SearchAlbum } from '../../../shared/contracts'
import api from '@/utils/request'

const props = defineProps<{ initial: string; busy: boolean; selected?: number }>()
defineEmits<{ select: [album: SearchAlbum] }>()
const query = ref(props.initial.slice(0, 200))
const results = ref<SearchAlbum[]>([])
const pending = ref(false)
const searched = ref(false)
const error = ref('')
const controller = new AbortController()
onBeforeUnmount(() => controller.abort())

function thumbnail(src: string) {
  if (!/^https?:\/\/[\w.-]+\.music\.(126\.net|163\.com)\//i.test(src)) return
  const url = new URL(src)
  url.protocol = 'https:'
  url.searchParams.set('param', '112y112')
  return url.href
}

async function search() {
  const key = query.value.trim()
  if (!key || pending.value || props.busy) return
  pending.value = true
  error.value = ''
  try {
    const { data } = await api.post<{ albums: SearchAlbum[] }>('/api/search/album', { key }, { signal: controller.signal })
    results.value = data.albums
    searched.value = true
  } catch {
    error.value = '搜索失败，请重试或使用本地图片。'
  } finally {
    pending.value = false
  }
}
</script>

<style scoped>
.query, button { display: flex; align-items: center; gap: 10px; }
.query { border: 1px solid var(--bd-color-strong); padding: 5px 5px 5px 14px; border-radius: 13px; }
.query:focus-within { border-color: var(--accent); }
input { flex: 1; min-width: 0; font-size: 15px; outline: none; background: none; color: inherit; border: 0; }
button { background: none; color: inherit; font: inherit; cursor: pointer; border: 0; border-radius: 9px; }
button:hover, button[aria-pressed=true], .query button { background: var(--surface-hover); }
button:disabled { opacity: .5; cursor: default; }
.query button { padding: 8px 14px; font-size: 13px; font-weight: 600; }
.albums { margin-top: 8px; max-height: 216px; overflow: auto; }
.albums button { width: 100%; padding: 7px; text-align: left; font-size: 14px; }
img { width: 42px; height: 42px; border-radius: 5px; background: var(--surface); }
span { flex: 1; min-width: 0; }
span, small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
small, p { font-size: 12px; color: var(--text-color-tertiary); }
small { margin-top: 3px; }
p { margin: 10px 0 0; }
[role=alert] { color: var(--danger); }
</style>
