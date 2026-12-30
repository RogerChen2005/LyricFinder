<template>
  <main class="batch" :class="{ embedded: scope }">
    <div class="content">
      <router-link v-if="!scope" to="/tools"><ChevronLeft :size="17" />工具</router-link>
      <h1>批量添加封面</h1>
      <p v-if="!supported">请使用桌面版 Chrome 或 Edge，通过 HTTPS 或 localhost 打开此工具。</p>
      <template v-else>
        <p v-if="scope">仅处理「{{ scope.name }}」中选定的 {{ scope.tracks.length }} 首歌曲。搜索时发送专辑名和歌手，音频留在本机。</p>
        <p v-else>只读取所选文件夹中的单曲，不扫描子文件夹。搜索时发送专辑名和歌手，音频留在本机。</p>
        <div class="bar">
          <button v-if="!scope" type="button" class="pick" :disabled="busy" @click="choose()"><FolderOpen :size="17" />选择文件夹</button>
          <button v-else-if="!directory && !busy" type="button" @click="choose(scope.directory)">重新扫描</button>
          <label><input type="checkbox" v-model="skip" :disabled="busy" @change="directory && choose(directory)" />跳过已有封面</label>
          <button v-if="busy" type="button" class="primary" @click="operation?.abort()">停止</button>
          <button v-else class="primary" type="button" :disabled="!count" @click="confirmDialog?.showModal()">
            <Save :size="16" />备份并写入 ({{ count }})
          </button>
        </div>
        <p v-if="busy" role="status">{{ progress }}</p>
        <p v-if="message" role="status">{{ message }}</p>
        <p v-if="error" role="alert">{{ error }}</p>
        <p v-if="backup" class="backup"><ShieldCheck :size="16" />备份位置　{{ directory?.name }}/{{ backup }}</p>
        <div v-if="!scope && !directory && !busy" class="intro">
          <Images :size="40" :stroke-width="1.3" />
          <h2>先预览，再批量写入</h2>
          <p>选择文件夹后，核对每张专辑的封面。确认后先备份全部勾选的原文件，再逐首替换。</p>
          <small>MP3 · FLAC · M4A · WAV · OGG · Opus</small>
        </div>
        <template v-if="directory && !scanning">
          <div class="summary">
            <h2>{{ directory.name }}</h2>
            <span>{{ groups.length }} 组 · 跳过 {{ skipped.length }} 首 · 读取失败 {{ errors.length }} 首</span>
          </div>
          <details v-if="skipped.length || errors.length">
            <summary>查看跳过和读取失败的文件</summary>
            <p v-for="item in errors" :key="item">{{ item }}</p>
            <p v-for="item in skipped" :key="item">{{ item }} · 已有封面</p>
          </details>
          <p v-if="groups.length">仅预选专辑和歌手唯一匹配且没有封面的歌曲。点击封面可放大查看。</p>
          <p v-else>{{ scope ? '所选范围内无可处理的歌曲。' : '当前文件夹没有需要处理的歌曲。' }}</p>
          <article v-for="group in groups" :key="group.key">
            <div class="album">
              <button class="thumb" type="button" :disabled="!group.candidate || !thumbnail(group.candidate.cover_img) || busy" aria-label="预览封面"
                @click="previewGroup(group)">
                <img v-if="group.candidate && thumbnail(group.candidate.cover_img)" :src="thumbnail(group.candidate.cover_img, 160)"
                  alt="" referrerpolicy="no-referrer" loading="lazy" />
                <Disc3 v-else :size="32" />
              </button>
              <div class="title">
                <strong>{{ group.candidate?.name || group.album || '未知专辑' }}</strong>
                <span>{{ group.candidate?.artist || group.artist || '未知歌手' }} · {{ group.tracks.length }} 首</span>
                <small :class="{ matched: ['exact','manual'].includes(group.status) }">{{ labels[group.status] }}</small>
              </div>
              <button type="button" :disabled="busy || group.tracks.every(row => row.done)" @click="editGroup(group)">
                <Search :size="15" />{{ group.candidate ? '更换' : '搜索' }}
              </button>
            </div>
            <div v-if="group.tracks.length > 1" class="select-group">
              <label>
                <input type="checkbox" :checked="group.tracks.every(row => row.selected || row.done)"
                  :indeterminate="group.tracks.some(row => row.selected) && group.tracks.some(row => !row.selected && !row.done)"
                  :disabled="busy || !group.candidate || group.tracks.every(row => row.done)"
                  @change="toggleGroup(group, ($event.target as HTMLInputElement).checked)" />
                选择本组
              </label>
            </div>
            <label v-for="row in group.tracks" :key="row.path" class="track">
              <input type="checkbox" v-model="row.selected" :disabled="busy || !group.candidate || row.done" />
              <span>{{ row.path }}<small>{{ [group.album, group.artist].filter(Boolean).join(' · ') || row.title }}</small></span>
              <small v-if="row.done" class="matched">已写入</small>
              <small v-else-if="row.error" class="failed">{{ row.error }}</small>
              <small v-else-if="row.hasCover">已有封面</small>
            </label>
          </article>
        </template>
      </template>
    </div>

    <dialog ref="chooser" @keydown.esc.stop @close="editing = undefined">
      <div class="dialog-heading"><h2>更换本组封面</h2><button aria-label="关闭" @click="chooser?.close()"><X :size="18" /></button></div>
      <AlbumSearch v-if="editing" :initial="editing.album || editing.tracks[0].title"
        :busy="false" :selected="editing.candidate?.id" @select="setAlbum" />
    </dialog>
    <dialog ref="large" @keydown.esc.stop @close="preview = undefined">
      <div class="dialog-heading"><h2>{{ preview?.name }}</h2><button aria-label="关闭" @click="large?.close()"><X :size="18" /></button></div>
      <img v-if="preview" class="large" :src="thumbnail(preview.cover_img, 800)" alt="专辑封面" referrerpolicy="no-referrer" />
      <p>{{ preview?.artist }}</p>
    </dialog>
    <dialog ref="confirmDialog" @keydown.esc.stop>
      <h2>确认替换 {{ count }} 首歌曲的封面？</h2>
      <p>将在「{{ directory?.name }}」内新建备份文件夹，复制并校验全部勾选的原文件，再写入封面并替换原文件。</p>
      <p v-if="scope">备份保留原有子文件夹结构。</p>
      <p v-if="overwrites" class="warning">其中 {{ overwrites }} 首已包含封面，将替换现有封面。</p>
      <p>请预留至少 {{ Math.ceil(backupBytes / 1024 / 1024) }} MB 备份空间和额外的临时写入空间。</p>
      <div class="actions">
        <button autofocus @click="confirmDialog?.close()">取消</button>
        <button class="primary" @click="save">确认备份并替换</button>
      </div>
    </dialog>
  </main>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, onBeforeUnmount, onMounted } from 'vue'
import { ChevronLeft, Disc3, FolderOpen, Images, Save, Search, ShieldCheck, X } from '@lucide/vue'
import type { SearchAlbum } from '../../../shared/contracts'
import { requireWriteAccess, type ToolScope } from '@/local/tool-scope'
import { canPickDirectory, pickDirectory, isCancelled } from '@/services/files'
import AlbumSearch from './AlbumSearch.vue'
import { thumbnail } from './cover'
import { saveCovers, scanCovers, selection, type CoverGroup } from './batch-cover'

const props = defineProps<{ scope?: ToolScope }>()
const emit = defineEmits<{ changed: [paths: string[]]; writing: [busy: boolean] }>()
const supported = !!props.scope || canPickDirectory()
const directory = shallowRef<FileSystemDirectoryHandle>()
const skip = ref(true)
const operation = shallowRef<AbortController>()
const busy = computed(() => !!operation.value)
const scanning = ref(false)
const groups = ref<CoverGroup[]>([])
const errors = ref<string[]>([])
const skipped = ref<string[]>([])
const progress = ref('')
const message = ref('')
const error = ref('')
const backup = ref('')
const chooser = ref<HTMLDialogElement>()
const large = ref<HTMLDialogElement>()
const confirmDialog = ref<HTMLDialogElement>()
const editing = ref<CoverGroup>()
const preview = ref<SearchAlbum>()
const labels = { pending: '正在搜索', exact: '匹配成功', review: '请核对版本', missing: '请手动匹配', failed: '搜索失败', manual: '手动选择' }
const selected = computed(() => selection(groups.value))
const rows = computed(() => selected.value.flatMap(item => item.tracks))
const count = computed(() => rows.value.length)
const overwrites = computed(() => rows.value.filter(row => row.hasCover).length)
const backupBytes = computed(() => rows.value.reduce((sum, row) => sum + row.file.size, 0))
const report = (text: string) => { progress.value = text }
onMounted(() => { if (props.scope) void choose(props.scope.directory) })
onBeforeUnmount(() => operation.value?.abort())

async function choose(current?: FileSystemDirectoryHandle) {
  if (busy.value) return
  const controller = new AbortController()
  operation.value = controller
  progress.value = '等待选择文件夹…'
  try {
    const picked = current ?? await pickDirectory()
    if (!picked || controller.signal.aborted) return
    scanning.value = true
    groups.value = []
    skipped.value = []
    errors.value = []
    directory.value = undefined
    error.value = message.value = ''
    if (!current) backup.value = ''
    progress.value = '正在读取文件夹…'
    const result = await scanCovers(picked, skip.value, controller.signal, report, props.scope?.tracks)
    directory.value = picked
    groups.value = result.groups
    skipped.value = result.skipped
    errors.value = result.errors
  } catch (e) {
    if (!isCancelled(e)) error.value = '无法读取文件夹，请检查访问权限。'
  } finally {
    scanning.value = false
    operation.value = undefined
  }
}

function toggleGroup(group: CoverGroup, checked: boolean) {
  for (const row of group.tracks) if (!row.done) row.selected = checked
}

function editGroup(group: CoverGroup) {
  editing.value = group
  chooser.value?.showModal()
}

function setAlbum(album: SearchAlbum) {
  const group = editing.value!
  group.candidate = album
  group.status = 'manual'
  if (!group.tracks.some(row => row.selected)) {
    for (const row of group.tracks) if (!row.done) row.selected = !row.hasCover
  }
  chooser.value?.close()
}

function previewGroup(group: CoverGroup) {
  preview.value = group.candidate
  large.value?.showModal()
}

async function save() {
  confirmDialog.value?.close()
  if (busy.value || !directory.value || !count.value) return
  const controller = new AbortController()
  const batch = selected.value
  operation.value = controller
  message.value = error.value = ''
  progress.value = '准备备份…'
  try {
    if (props.scope) {
      emit('writing', true)
      await requireWriteAccess(props.scope.directory)
    }
    const { written, failed } = await saveCovers(directory.value, batch, controller.signal, report, name => { backup.value = name })
    message.value = '已写入 ' + written + ' 首，失败 ' + failed + ' 首'
  } catch (e) {
    if (controller.signal.aborted) message.value = '已停止，已完成的文件和备份会保留。'
    else error.value = e instanceof Error ? e.message : '请检查文件夹写入权限'
  } finally {
    operation.value = undefined
    if (props.scope) {
      const written = batch.flatMap(group => group.tracks.filter(row => row.done).map(row => row.path))
      if (written.length) emit('changed', written)
      emit('writing', false)
    }
  }
}
</script>

<style scoped>
.batch { height: 100%; overflow: auto; box-sizing: border-box; padding: 30px var(--inset) 60px; }
.batch.embedded { height: auto; padding: 0; overflow: visible; }
.batch.embedded .bar { top: 0; }
.content { max-width: 888px; margin: auto; }
a, button, label, .bar, .album, .summary, .backup, .dialog-heading, .actions { display: flex; align-items: center; gap: 8px; }
a, p, summary, .summary span { color: var(--text-color-secondary); font-size: 13px; }
a { width: fit-content; text-decoration: none; }
h1 { margin: 20px 0 8px; font-size: 28px; }
h2, p { margin: 0; overflow-wrap: anywhere; }
p { line-height: 1.7; margin: 10px 0; }
h2 { font-size: 18px; }
.bar, .summary { flex-wrap: wrap; gap: 16px; }
.bar { position: sticky; z-index: 1; top: -30px; background: var(--glass-thick); padding: 14px; border: 1px solid var(--bd-color); border-radius: 16px; margin: 20px 0; }
button { justify-content: center; padding: 10px 14px; border-radius: 10px; background: var(--surface);
  color: inherit; border: 1px solid var(--bd-color); font-size: 14px; font-weight: 550; cursor: pointer; }
button:hover:not(:disabled) { background: var(--surface-hover); }
button:disabled { opacity: .48; cursor: default; }
button.primary { margin-left: auto; background: var(--text-color); color: var(--bg-color-solid); }
button.primary:hover:not(:disabled) { background: var(--text-color); opacity: .85; }
label, summary { font-size: 13px; cursor: pointer; }
input { margin: 0; width: 16px; height: 16px; flex-shrink: 0; }
.backup svg { flex-shrink: 0; }
.intro { text-align: center; padding: 12vh 4vw; color: var(--text-color-tertiary); }
.intro h2 { margin-top: 14px; color: var(--text-color); }
small { display: block; color: var(--text-color-tertiary); font-size: 12px; }
.summary, .dialog-heading { justify-content: space-between; margin: 22px 0 14px; }
article { background: var(--surface); border: 1px solid var(--bd-color); border-radius: 18px; margin-top: 16px; padding: 16px 20px; }
.album { gap: 15px; padding-bottom: 12px; }
.thumb { flex-shrink: 0; overflow: hidden; width: 76px; height: 76px; padding: 0; }
.thumb img { height: 100%; width: 100%; object-fit: cover; }
.title, .track span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.title span { display: block; margin: 4px 0; font-size: 13px; color: var(--text-color-secondary); }
.track, .select-group { padding: 12px 0; border-top: 1px solid var(--bd-color); }
.track { gap: 12px; font-size: 14px; }
.track small { margin-top: 2px; }
.track > small { max-width: 38%; overflow-wrap: anywhere; }
.matched, .backup { color: var(--success); }
[role=alert], .failed { color: var(--danger); }
.warning { color: var(--warning); }
dialog { padding: 24px; color: inherit; background: var(--bg-color-solid); border: 1px solid var(--bd-color-strong);
  border-radius: 18px; width: min(420px, 78vw); max-height: 80vh; }
dialog::backdrop { background: var(--sheet-tint); backdrop-filter: blur(8px); }
.dialog-heading { margin-top: 0; }
.dialog-heading button { padding: 8px; }
.large { display: block; width: 100%; border-radius: 12px; }
.actions { justify-content: flex-end; margin-top: 20px; }
.actions .primary { margin: 0; }
@media (max-width: 560px) {
  .batch { padding: 20px 14px; }
  article { padding: 14px; }
  .bar { top: -20px; gap: 10px; padding: 10px; }
  .bar .primary { width: 100%; }
  button { padding: 9px; font-size: 13px; }
  .thumb { width: 54px; height: 54px; }
  .album { gap: 9px; }
}
</style>
