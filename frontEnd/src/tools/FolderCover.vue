<template>
  <main class="cover-page" :class="{ embedded: initialFile }" @dragover.prevent @drop.prevent="onDrop">
    <div class="editor">
      <header>
        <router-link v-if="!initialFile" to="/tools"><ChevronLeft :size="17" />工具</router-link>
        <span><ShieldCheck :size="16" />音频仅在本机处理</span>
      </header>
      <h1>单曲添加封面</h1>
      <div class="workspace">
        <section class="preview" aria-label="封面预览">
          <div class="sleeve">
            <div class="record"></div>
            <div class="art">
              <img v-if="preview" :src="preview" :alt="artwork ? '新封面' : '原封面'" />
              <Disc3 v-else :size="74" :stroke-width="1.1" />
            </div>
          </div>
          <h2>{{ track?.title || '尚未选择单曲' }}</h2>
          <p>{{ track ? [track.artist, track.album].filter(Boolean).join(' · ') || '暂无歌手和专辑信息' : '选择音频后可预览封面' }}</p>
          <div v-if="track" class="caption">
            {{ artwork ? '新封面 · ' + artwork.width + ' × ' + artwork.height : preview ? '原封面' : '未嵌入封面' }}
            <button v-if="artwork" type="button" :disabled="!!busy" @click="resetArtwork">
              <Undo2 :size="14" />撤销
            </button>
          </div>
        </section>

        <section v-if="replaced" class="controls">
          <h3>封面已保存</h3>
          <p class="done" role="status">已更新封面并保留原文件备份。</p>
          <p>备份位置　{{ backup }}</p>
        </section>
        <section v-else class="controls" aria-label="编辑单曲">
          <h3>音频文件</h3>
          <input ref="audioInput" type="file" hidden :accept="audioExtensions" aria-label="选择音频文件" @change="choose($event, 'audio')" />
          <button type="button" class="picker" :disabled="!!busy || !!initialFile" @click="audioInput?.click()">
            <FileMusic :size="24" />
            <span><strong>{{ track?.file.name || '选择单曲或拖到这里' }}</strong>
              <small>{{ track ? formatSize(track.file.size) + (initialFile ? '' : ' · 点击更换') : 'MP3、FLAC、M4A、WAV、OGG、Opus' }}</small>
            </span>
            <ArrowUpFromLine v-if="!initialFile" :size="17" />
          </button>

          <h3>封面来源</h3>
          <div class="sources">
            <button type="button" :aria-pressed="!online" :disabled="!!busy" @click="setSource(false)">
              <ImageIcon :size="16" />本地图片
            </button>
            <button type="button" :aria-pressed="online" :disabled="!!busy" @click="setSource(true)">
              <Search :size="16" />搜索专辑
            </button>
          </div>
          <input ref="imageInput" type="file" hidden accept="image/jpeg,image/png" aria-label="选择封面图片" @change="choose($event, 'image')" />
          <button v-if="!online" class="picker" type="button" :disabled="!!busy || !track" @click="imageInput?.click()">
            <ImagePlus :size="24" />
            <span><strong>{{ artwork && !artwork.id ? artwork.name : '选择图片或拖到这里' }}</strong>
              <small>{{ artwork && !artwork.id ? formatSize(artwork.blob.size) + ' · 点击更换' : 'JPG 或 PNG，最大 8 MB' }}</small>
            </span>
          </button>
          <AlbumSearch v-else-if="track" :key="track.file.name" :initial="track.album || track.artist || track.title"
            :busy="!!busy" :selected="artwork?.id" @select="useAlbum" />
          <p v-else>请先选择单曲，再搜索专辑。</p>

          <button class="export" type="button" :disabled="!!busy || !track || !artwork" @click="save">
            <LoaderCircle v-if="busy" class="spinner" :size="19" /><Download v-else :size="19" />
            {{ busy || '导出带封面的副本' }}
          </button>
          <button v-if="scope" type="button" class="replace" :disabled="!!busy || !track || !artwork"
            @click="confirmDialog?.showModal()"><ShieldCheck :size="18" />备份并替换原文件</button>
          <p v-if="backup" role="status" class="done">备份位置　{{ backup }}</p>
          <p v-if="error" role="alert">{{ error }}</p>
          <p v-else-if="saved" class="done" role="status">已导出 {{ saved }}</p>
          <p v-else class="note">{{ scope ? '导出副本会保留原文件。选择替换时会先备份并校验。' : '只更改封面，保留原文件。' }}</p>
        </section>
      </div>
    </div>
    <dialog ref="confirmDialog">
      <h2>确认替换封面？</h2>
      <p>将在歌曲所在文件夹备份并校验原文件，再替换「{{ scope?.tracks[0]?.path }}」的封面。</p>
      <div>
        <button autofocus @click="confirmDialog?.close()">取消</button>
        <button @click="replace">确认备份并替换</button>
      </div>
    </dialog>
  </main>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { ArrowUpFromLine, ChevronLeft, Disc3, Download, FileMusic, Image as ImageIcon, ImagePlus, LoaderCircle, Search, ShieldCheck, Undo2 } from '@lucide/vue'
import type { SearchAlbum } from '../../../shared/contracts'
import { saveFile } from '@/services/files'
import AlbumSearch from './AlbumSearch.vue'
import { albumArtwork, audioExtensions, readArtwork, readTrack, writeArtwork } from './cover'
import { backupFolder, backupTrack, replaceTrack } from './cover-backup'
import { requireWriteAccess, trackDirectory, type ToolScope } from '@/local/tool-scope'

const props = defineProps<{ initialFile?: File; scope?: ToolScope }>()
const emit = defineEmits<{ changed: [paths: string[]]; writing: [busy: boolean] }>()
const confirmDialog = ref<HTMLDialogElement>()
const backup = ref('')
const replaced = ref(false)
onMounted(() => { if (props.initialFile) void load(props.initialFile, 'audio') })

const audioInput = ref<HTMLInputElement>()
const imageInput = ref<HTMLInputElement>()
const track = shallowRef<Awaited<ReturnType<typeof readTrack>>>()
const artwork = shallowRef<Awaited<ReturnType<typeof readArtwork>> & { id?: number }>()
const preview = ref('')
const online = ref(false)
const busy = ref('')
const error = ref('')
const saved = ref('')
const controller = new AbortController()
const { signal } = controller
onBeforeUnmount(() => controller.abort())

watch(() => artwork.value?.blob ?? track.value?.artwork, (blob, _, cleanup) => {
  const url = blob ? URL.createObjectURL(blob) : ''
  preview.value = url
  if (url) cleanup(() => URL.revokeObjectURL(url))
})

function formatSize(bytes: number) {
  return bytes < 1024 ** 2 ? Math.ceil(bytes / 1024) + ' KB' : (bytes / 1024 ** 2).toFixed(1) + ' MB'
}

function resetArtwork() {
  artwork.value = undefined
  error.value = saved.value = ''
}

function setSource(value: boolean) {
  online.value = value
  error.value = ''
}

async function run(label: string, task: () => Promise<void>) {
  if (busy.value || replaced.value) return
  busy.value = label
  error.value = saved.value = ''
  try {
    await task()
  } catch (e) {
    if (!signal.aborted) error.value = e instanceof Error ? e.message : '操作失败，请重试'
  } finally {
    busy.value = ''
  }
}

function choose(event: Event, kind: 'audio' | 'image') {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) void load(file, kind)
}

function load(file: File, kind: 'audio' | 'image') {
  return run('正在读取…', async () => {
    if (kind === 'audio') {
      track.value = await readTrack(file)
      resetArtwork()
      online.value = false
    } else {
      if (!track.value) throw new Error('请先选择一首单曲')
      artwork.value = await readArtwork(file, file.name)
      online.value = false
    }
  })
}

function onDrop(event: DragEvent) {
  if (busy.value) return
  const files = event.dataTransfer?.files
  if (files?.length !== 1) {
    error.value = '一次请拖入一个音频文件或一张图片'
    return
  }
  const file = files[0]
  if (props.initialFile && !/\.(jpe?g|png)$/i.test(file.name)) {
    error.value = '编辑曲库歌曲时只能拖入 JPG 或 PNG 封面图片'
    return
  }
  void load(file, file.type.startsWith('image/') || /\.(jpe?g|png)$/i.test(file.name) ? 'image' : 'audio')
}

function useAlbum(album: SearchAlbum) {
  void run('正在获取封面…', async () => {
    artwork.value = await albumArtwork(album, signal)
  })
}

function save() {
  const song = track.value
  const image = artwork.value
  if (!song || !image) return
  void run('正在写入并校验…', async () => {
    const copy = await writeArtwork(song.file, image.blob, signal)
    signal.throwIfAborted()
    await saveFile(song.outputName, copy)
    saved.value = song.outputName
  })
}

async function replace() {
  confirmDialog.value?.close()
  const { scope, initialFile } = props
  const image = artwork.value
  if (busy.value || !scope || !image || !initialFile || replaced.value) return
  emit('writing', true)
  try {
    await run('正在备份并校验…', async () => {
      await requireWriteAccess(scope.directory)
      const path = scope.tracks[0].path
      const parent = await trackDirectory(scope.directory, path)
      const folder = await backupFolder(parent)
      const original = await backupTrack(folder, initialFile, signal)
      backup.value = path.slice(0, path.lastIndexOf('/') + 1) + folder.name + '/' + original.name
      busy.value = '正在写入并校验…'
      const output = await writeArtwork(original, image.blob, signal)
      await replaceTrack(parent, initialFile, original, output, signal)
      replaced.value = true
      emit('changed', [path])
    })
  } finally {
    emit('writing', false)
  }
}
</script>

<style scoped>
.cover-page { height: 100%; overflow: auto; box-sizing: border-box; padding: 30px clamp(18px, 5vw, 60px) 44px; }
.cover-page.embedded { padding: 4px 8px 24px; height: auto; }
.embedded .picker:disabled { opacity: .85; cursor: default; }
.replace { padding: 12px; width: 100%; margin-top: 8px; border: 1px solid var(--bd-color-strong); }
dialog { width: min(380px, 80vw); color: var(--text-color); background: var(--bg-color-solid); padding: 22px; border: 1px solid var(--bd-color); border-radius: 16px; }
dialog::backdrop { background: var(--sheet-tint); backdrop-filter: blur(8px); }
dialog div { display: flex; gap: 10px; margin-top: 18px; justify-content: flex-end; }
dialog button { padding: 10px; background: var(--surface-hover); }
.editor { max-width: 900px; margin: auto; }
header, header span, a, button, .caption { display: flex; align-items: center; gap: 7px; }
header { justify-content: space-between; font-size: 13px; color: var(--text-color-secondary); }
a { color: inherit; text-decoration: none; }
a:hover { color: var(--text-color); }
h1 { margin: 26px 0 32px; font-size: clamp(25px, 3vw, 32px); letter-spacing: -.04em; }
.workspace { display: grid; grid-template-columns: 1fr 1fr; gap: clamp(30px, 6vw, 74px); }
section { min-width: 0; }
.preview { padding: 18px 0; text-align: center; }
.sleeve { position: relative; width: 74%; aspect-ratio: 1; margin: 0 auto 28px 4%; }
.record, .art { position: absolute; inset: 0; box-shadow: var(--shadow-lg); }
.record { border-radius: 50%; transform: translateX(30%) scale(.93); border: 1px solid #ffffff12;
  background: radial-gradient(circle, #151516 2%, #aeada3 2.5% 24%, transparent 24.5%),
    repeating-radial-gradient(circle, transparent 0 2px, #ffffff0d 2.5px 3px),
    conic-gradient(from 15deg, #101012, #48484b 14%, #141414 26%, #09090a 44%, #414143 65%, #101012 85%); }
.art { display: grid; place-items: center; border-radius: 12px; overflow: hidden;
  background: linear-gradient(135deg,var(--bg-color-elevated),var(--bg-color-solid)); color: var(--text-color-tertiary);
  outline: 1px solid var(--bd-color); outline-offset: -1px; }
.art img { width: 100%; height: 100%; object-fit: contain; position: absolute; }
h2 { font-size: 21px; margin: 0; overflow-wrap: anywhere; }
p, small, .caption { font-size: 13px; color: var(--text-color-secondary); overflow-wrap: anywhere; }
p, .caption { margin: 8px 0 0; }
.caption { margin-top: 16px; justify-content: center; color: var(--text-color-tertiary); }
.caption button { color: var(--text-color); font-size: 13px; padding: 6px 10px; }
h3 { margin: 0 0 12px; font-size: 15px; }
h3:not(:first-child) { margin-top: 26px; }
button { background: transparent; justify-content: center; color: inherit; border: 0; border-radius: 10px; font-size: 14px;
  cursor: pointer; transition: background var(--transition-fast), opacity var(--transition-fast); }
button:hover:not(:disabled) { background: var(--surface-hover); }
button:disabled { cursor: default; opacity: .5; }
.picker { width: 100%; justify-content: flex-start; text-align: left; gap: 14px; padding: 18px;
  background: var(--surface); border: 1px dashed var(--bd-color-strong); border-radius: 14px; }
.picker span { min-width: 0; flex: 1; }
strong, small { display: block; }
strong { font-weight: 550; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
small { font-size: 12px; color: var(--text-color-tertiary); margin-top: 4px; }
.sources { display: flex; background: var(--surface); border: 1px solid var(--bd-color); padding: 4px; border-radius: 14px; margin-bottom: 14px; }
.sources button { flex: 1; min-height: 38px; color: var(--text-color-tertiary); }
.sources [aria-pressed=true] { background: var(--glass-selected); color: var(--text-color); box-shadow: var(--shadow-sm); }
.export { margin-top: 30px; width: 100%; height: 48px; background: var(--text-color); color: var(--bg-color-solid);
  border-radius: 14px; font-weight: 650; gap: 9px; }
.export:hover:not(:disabled) { background: var(--text-color); opacity: .9; }
.export + p { font-size: 12px; text-align: center; }
[role=alert] { color: var(--danger); }
.done { color: var(--success); }
.spinner { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (max-width: 690px) {
  .editor { max-width: 440px; }
  .cover-page { padding: max(18px, env(safe-area-inset-top)) 20px max(28px,env(safe-area-inset-bottom)); }
  .workspace { grid-template-columns: 1fr; gap: 20px; }
  h1 { margin: 14px 0 16px; }
  .preview { padding: 0; }
  .sleeve { width: min(40vw, 178px); margin: 0 auto 14px; transform: translateX(-12%); }
  h2 { font-size: 18px; }
  .caption, p { margin-top: 4px; }
  .picker { padding: 13px; }
  h3:not(:first-child), .export { margin-top: 18px; }
}
</style>
