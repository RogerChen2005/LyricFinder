<template>
  <div class="duplicates">
    <h2>检查重复歌曲</h2>
    <div class="modes">
      <button v-for="(label, value) in modes" :key="value" class="pill" :aria-pressed="mode === value"
        @click="mode = value">{{ label }}</button>
    </div>
    <p>找到 {{ groups.length }} 组相似项。逐字节比对会把同组其他文件与第一首比较，不会删除或修改文件。</p>
    <section v-for="group in groups.slice(0, limit)" :key="group[0].key">
      <header>
        <strong>{{ group[0].title }}</strong>
        <button v-if="checking === group[0].key" class="pill" @click="operation?.abort()">停止比对</button>
        <button v-else class="pill" :disabled="!!checking" @click="compare(group)">逐字节比对</button>
      </header>
      <article v-for="(track, i) in group" :key="track.key">
        <button class="square" :aria-label="'试听本地歌曲 ' + track.path" title="播放这首歌" @click="player.listen(library.asSong(track))">
          <Play :size="16" />
        </button>
        <div>
          <p>{{ folders.get(track.rootId) }}/{{ track.path }}</p>
          <small>{{ track.format }} · {{ sizeText(track.size) }} · {{ duration(track.duration) }} · {{ artistName(track) }}</small>
        </div>
        <small class="result">{{ !i ? '对照文件' : results[track.key] }}</small>
      </article>
    </section>
    <button v-if="groups.length > limit" class="pill" @click="limit += 30">查看更多</button>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Play } from '@lucide/vue'
import { usePlayerStore } from '@/stores/player'
import { useLocalLibrary } from '@/stores/local'
import { duplicateGroups, identicalFiles, type MatchBy } from './duplicates'
import { artistName, sizeText, duration } from './catalog'
import type { LocalTrack } from './types'

const props = defineProps<{ tracks: LocalTrack[]; folders: Map<string, string> }>()
const library = useLocalLibrary()
const player = usePlayerStore()
const modes = { title: '歌名和歌手', filename: '文件名', size: '文件大小' }
const mode = ref<MatchBy>('title')
const groups = computed(() => duplicateGroups(props.tracks, mode.value))
const checking = ref('')
const limit = ref(30)
const results = ref<Record<string, string>>({})
let operation: AbortController | undefined
watch(mode, () => {
  operation?.abort()
  results.value = {}
  limit.value = 30
})
onBeforeUnmount(() => operation?.abort())
async function compare(group: LocalTrack[]) {
  checking.value = group[0].key
  operation = new AbortController()
  const { signal } = operation
  try {
    const first = await library.file(group[0].key)
    for (const track of group.slice(1)) {
      if (signal.aborted) break
      try {
        const same = await identicalFiles(first, await library.file(track.key), signal)
        if (!signal.aborted) results.value[track.key] = same ? '完全相同' : '内容不同'
      } catch {
        if (!signal.aborted) results.value[track.key] = '读取失败'
      }
    }
  } catch {
    if (!signal.aborted) for (const item of group.slice(1)) results.value[item.key] = '对照文件不可读'
  } finally {
    checking.value = ''
  }
}
</script>

<style scoped>
.duplicates { font-size: 14px; }
.modes, header, article { display: flex; align-items: center; gap: 10px; }
.modes { flex-wrap: wrap; margin: 18px 0 12px; }
.modes .pill[aria-pressed=true] { color: var(--bg-color); background: var(--text-color); }
p { font-size: 13px; line-height: 1.6; }
small { color: var(--text-color-secondary); }
section { background: var(--surface); border-radius: 12px; padding: 12px 18px; margin: 12px 0; overflow-wrap: anywhere; }
header { justify-content: space-between; margin-bottom: 10px; }
article { padding: 10px 0; border-top: 1px solid var(--bd-color); }
.result { margin-left: auto; min-width: 4em; }
</style>
