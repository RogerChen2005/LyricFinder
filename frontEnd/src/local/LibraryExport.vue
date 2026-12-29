<template>
  <section class="library-export" aria-label="导出曲目">
    <div class="options" role="group" aria-label="导出格式">
      <button v-for="(info, key) in formats" :key="key" type="button" :aria-label="key.toUpperCase()"
        :disabled="key === 'm3u8' && !!folders" :aria-pressed="format === key" @click="changeFormat(key)">
        <component :is="icons[key]" :size="21" aria-hidden="true" />
        <strong>{{ key.toUpperCase() }}</strong>
        <small>{{ info.label }}</small>
      </button>
    </div>

    <p v-if="folders">跨目录清单的路径以文件夹名开头，同名文件夹自动编号。导出 M3U8 需要先选择单个文件夹。</p>
    <p v-if="format === 'm3u8'">把播放列表放进「{{ name }}」根目录，与歌曲保持原有的相对位置，再用支持 M3U8 的播放器打开。</p>
    <p v-else-if="format === 'csv'">用电子表格查看歌曲标签、音频参数和相对路径。以公式符号开头的文本会添加单引号保护。</p>
    <p v-else>保留原始标签、音频参数、相对路径和封面、歌词状态。时长以秒计，文件大小以字节计。</p>

    <div class="summary">
      <strong>{{ filename }}</strong>
      <span>{{ tracks.length }} 首</span>
    </div>
    <div class="preview" aria-label="文件内容预览">
      <small>预览{{ tracks.length > limit ? '前 ' + limit + ' 首' : '' }}</small>
      <pre v-if="sample.text" tabindex="0">{{ sample.text }}</pre>
    </div>
    <p v-if="error || sample.error" role="alert" class="problem">{{ error || sample.error }}</p>
    <div class="output">
      <span>仅在本机生成清单，不复制音频。</span>
      <button class="primary pill" type="button" :disabled="!tracks.length || !!sample.error || saving" @click="download">
        <Download aria-hidden="true" />导出 {{ format.toUpperCase() }}
      </button>
    </div>
    <p v-if="saved" role="status">已发起下载，请查看浏览器的下载记录。</p>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { Download, FileJson, FileSpreadsheet, ListMusic } from '@lucide/vue'
import { saveFile } from '@/services/files'
import type { LocalTrack } from './types'
import { exportName, exportText, formats, type ExportFormat } from './library-export'

const props = defineProps<{ tracks: LocalTrack[]; name: string; folders?: Map<string, string> }>()
const icons = { m3u8: ListMusic, csv: FileSpreadsheet, json: FileJson }
const format = ref<ExportFormat>(props.folders ? 'csv' : 'm3u8')
const saving = ref(false)
const saved = ref(false)
const error = ref('')
const filename = computed(() => exportName(format.value, props.name))
const limit = 3
const sample = computed(() => {
  try {
    return { text: content(props.tracks.slice(0, limit)).trimEnd() }
  } catch (reason) {
    return { error: message(reason) }
  }
})

function content(tracks: LocalTrack[]) {
  const folders = props.folders
  if (!folders) return exportText(format.value, props.name, tracks)
  return exportText(format.value, props.name, tracks.map(track => {
    const prefix = folders.get(track.rootId) + '/'
    return {
      ...track, path: prefix + track.path,
      lyricPath: track.lyricPath && prefix + track.lyricPath,
      coverPath: track.coverPath && prefix + track.coverPath,
    }
  }))
}
function message(reason: unknown) {
  return reason instanceof Error ? reason.message : '无法生成清单，请重试。'
}
function changeFormat(key: ExportFormat) {
  format.value = key
  saved.value = false
  error.value = ''
}
async function download() {
  if (!props.tracks.length || saving.value) return
  saving.value = true
  saved.value = false
  error.value = ''
  try {
    const text = content(props.tracks)
    await saveFile(filename.value, new Blob([text], { type: formats[format.value].mime + ';charset=utf-8' }))
    saved.value = true
  } catch (reason) {
    error.value = message(reason)
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.library-export { max-width: 720px; margin: auto; color: var(--text-color); }
.options { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.library-export .options button {
  display: grid;
  gap: 4px;
  justify-items: center;
  padding: 16px 4px;
  background: var(--surface);
  border: 1px solid var(--bd-color);
  border-radius: var(--radius-md);
}
.options button:hover { background: var(--surface-hover); }
.library-export .options button[aria-pressed="true"] {
  color: var(--accent);
  background: var(--accent-subtle);
  border-color: currentColor;
}
.options svg { margin-bottom: 4px; }
p, small, .output span { font-size: 13px; line-height: 1.6; color: var(--text-color-secondary); }
p { margin: 14px 0; overflow-wrap: anywhere; }
.summary, .output { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.summary strong { overflow-wrap: anywhere; }
.summary span { color: var(--text-color-secondary); white-space: nowrap; }
.preview { margin: 10px 0 16px; padding: 10px 14px; background: var(--surface); border-radius: var(--radius-sm); }
.preview pre {
  max-height: min(20vh, 180px);
  overflow: auto;
  overscroll-behavior: contain;
  margin: 6px 0 0;
  font: 12px/1.7 ui-monospace, Consolas, monospace;
  scrollbar-width: thin;
}
@media (max-width: 520px) {
  .options { gap: 6px; }
  .library-export .options button { padding-block: 11px; }
  .options small { font-size: 12px; }
  .output { align-items: stretch; flex-direction: column; }
}
</style>
