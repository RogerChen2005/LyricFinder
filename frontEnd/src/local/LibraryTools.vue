<template>
  <el-dialog v-model="visible" :title="tool ? title : '整理音乐'" :width="tool ? 'min(1020px, 96vw)' : 'min(470px, 94vw)'"
    class="local-dialog library-tool" append-to-body :close-on-click-modal="false" :show-close="!writing"
    :close-on-press-escape="!writing" destroy-on-close @closed="release">
    <template v-if="!tool">
      <label v-if="folders.length > 1" class="choose">
        选择整理范围
        <select v-model="rootId" aria-label="要整理的文件夹">
          <option value="">所有文件夹（查重与导出）</option>
          <option v-for="folder in folders" :value="folder.id" :key="folder.id">{{ folderNames.get(folder.id) }}</option>
        </select>
      </label>
      <p class="scope">{{ scopeName }} · {{ hasSelection ? '已选' : '当前结果' }} {{ tracks.length }} 首</p>
      <p v-if="!rootId" class="scope">如需修改文件或导出 M3U8，请先选择一个文件夹。</p>
      <p v-else-if="locked" class="scope">请先在文件夹管理中重新授权。</p>
      <p v-else-if="!scope" class="scope">临时导入支持查重、导出和单曲封面副本。写回原文件需通过“添加文件夹”授权。</p>
      <div class="options">
        <button :disabled="!scope || locked" aria-label="编辑标签" @click="start('tags')">
          <Tags /><span>编辑标签<small>本地修改歌曲和专辑信息，先预览并备份。</small></span><ChevronRight />
        </button>
        <button aria-label="检查重复歌曲" @click="start('duplicates')">
          <CopyCheck /><span>检查重复歌曲<small>按歌名、文件名或大小查找，可逐字节比对。</small></span><ChevronRight />
        </button>
        <button aria-label="导出清单" @click="start('export')">
          <FileOutput /><span>导出清单<small>保存为 M3U8 播放列表、CSV 或 JSON。</small></span><ChevronRight />
        </button>
        <button :disabled="!scope || locked" aria-label="匹配歌词" @click="start('FolderLyric')">
          <Captions /><span>匹配歌词<small>用歌名和歌手在线搜索，跳过已有的同名 LRC。</small></span><ChevronRight />
        </button>
        <button :disabled="!scope || locked" aria-label="批量添加封面" @click="start('BatchCover')">
          <Images /><span>批量添加封面<small>用专辑和歌手在线搜索，默认跳过已有内嵌封面的歌曲。</small></span><ChevronRight />
        </button>
        <button v-if="tracks.length === 1" :disabled="locked || !canEdit(tracks[0])" aria-label="单曲添加封面" @click="start('FolderCover')">
          <ImagePlus /><span>单曲添加封面<small>{{ canEdit(tracks[0]) ? '使用本地图片或搜索专辑，支持导出副本。' : '此音频格式暂不支持写入封面。' }}</small></span><ChevronRight />
        </button>
      </div>
      <p class="hint">只处理当前范围内的歌曲。搜索会发送以上文字信息，音频留在本机。确认写入时才申请写入权限。</p>
    </template>
    <template v-else>
      <p v-if="error" role="alert" class="notice problem">{{ error }}</p>
      <LibraryExport v-else-if="tool === 'export'" :tracks="tracks" :name="scopeName" :folders="rootId ? undefined : folderNames" />
      <DuplicateInspector v-else-if="tool === 'duplicates'" :tracks="tracks" :folders="folderNames" />
      <TagEditor v-else-if="tool === 'tags' && scope" :scope="scope" @changed="changed = true" @writing="writing = $event" />
      <p v-else-if="tool === 'FolderCover' && !file" role="status">正在读取歌曲…</p>
      <component v-else :is="tools[tool]" :scope="scope" v-bind="tool === 'FolderCover' ? { initialFile: file } : {}"
        @changed="changed = true" @writing="writing = $event" />
    </template>
    <template v-if="tool" #footer>
      <button class="pill primary" :disabled="writing" @click="visible = false">{{ writing ? '正在写入…' : '返回曲库' }}</button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, ref, shallowRef } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { Captions, ChevronRight, CopyCheck, FileOutput, ImagePlus, Images, Tags } from '@lucide/vue'
import { useLocalLibrary } from '@/stores/local'
import tools from '@/tools'
import type { LocalTrack } from './types'
import { type ToolScope, canEditCover as canEdit } from './tool-scope'
import DuplicateInspector from './DuplicateInspector.vue'
import LibraryExport from './LibraryExport.vue'

const TagEditor = defineAsyncComponent(() => import('./TagEditor.vue'))

const library = useLocalLibrary()
const visible = ref(false)
const hasSelection = ref(false)
const rootId = ref('')
const input = shallowRef<LocalTrack[]>([])
const file = shallowRef<File>()
const writing = ref(false)
const changed = ref(false)
const error = ref('')
const tool = ref<'' | 'BatchCover' | 'FolderLyric' | 'FolderCover' | 'export' | 'duplicates' | 'tags'>('')
const title = computed(() => scopeName.value + ' · ' + tracks.value.length + ' 首')
const folders = computed(() => {
  const ids = new Set(input.value.map(t => t.rootId))
  return library.roots.filter(item => ids.has(item.id))
})
const root = computed(() => library.byId.get(rootId.value))
const folderNames = computed(() => {
  const names = new Map<string, string>()
  const used = new Set<string>()
  for (const folder of folders.value) {
    const base = folder.name || '本地音乐'
    let name = base
    let count = 1
    while (used.has(name)) name = base + ' (' + ++count + ')'
    used.add(name)
    names.set(folder.id, name)
  }
  return names
})
const scopeName = computed(() => folderNames.value.get(rootId.value) || '所有文件夹')
const tracks = computed(() => rootId.value ? input.value.filter(track => track.rootId === rootId.value) : input.value)
const locked = computed(() => library.locked.has(rootId.value))
const scope = computed<ToolScope | undefined>(() => {
  const folder = root.value
  if (!folder || folder.source instanceof Map) return
  return { directory: folder.source, name: folder.name, tracks: tracks.value }
})

function show(items: LocalTrack[], selection = false, single = false) {
  if (!items.length || library.scanning) return
  input.value = items
  rootId.value = folders.value.length > 1 ? '' : items[0].rootId
  hasSelection.value = selection
  visible.value = true
  if (single) void start('FolderCover')
}
defineExpose({ show })

async function start(kind: typeof tool.value) {
  tool.value = kind
  if (kind !== 'FolderCover') return
  const song = tracks.value[0]
  try {
    const selected = await library.file(song.key)
    if (song === tracks.value[0]) file.value = selected
  } catch {
    error.value = '无法读取这首歌曲，请检查文件夹权限并重新扫描。'
  }
}

function release() {
  const folder = root.value
  if (changed.value && folder) void library.refresh(folder, false)
  input.value = []
  error.value = tool.value = ''
  changed.value = false
  file.value = undefined
}
onBeforeRouteLeave(() => !writing.value)
onBeforeUnmount(release)
</script>

<style scoped>
.scope, .hint, .choose { color: var(--text-color-secondary); font-size: 13px; line-height: 1.7; overflow-wrap: anywhere; }
.choose { display: grid; gap: 8px; margin-bottom: 10px; }
.choose select { background: var(--bg-color-solid); color: inherit; padding: 8px; border: 1px solid var(--bd-color-strong); border-radius: 10px; }
.options { display: grid; gap: 8px; margin: 14px auto; }
.options button { display: flex; align-items: center; gap: 14px; padding: 15px; border-radius: 12px; background: var(--surface); text-align: left; }
.options button:hover:not(:disabled) { background: var(--surface-hover); }
.options svg { flex-shrink: 0; width: 21px; }
.options span { font-weight: 600; flex: 1; }
.options small { display: block; font-size: 12px; font-weight: 400; color: var(--text-color-secondary); line-height: 1.6; margin-top: 4px; }
</style>
<style>
body .library-tool { margin-top: 6vh; margin-bottom: 6vh; }
.library-tool .el-dialog__body { max-height: calc(88dvh - 140px); }
.library-tool .el-dialog__title { overflow-wrap: anywhere; }
.library-tool .el-dialog__body > .batch { padding: 6px 4px 22px; height: auto; }
.library-tool .el-dialog__body h1 { margin-top: 10px; font-size: 24px; }
@media (max-width: 620px) {
  body .library-tool { margin-block: 3vh; padding: 17px; }
  .library-tool .el-dialog__body { max-height: calc(94dvh - 145px); }
}
</style>
