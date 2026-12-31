<template>
  <header class="heading">
    <div class="summary">
      <h1 class="hide_text" :title="title">{{ title }}</h1>
      <label v-if="library.roots.length" class="switch">
        <span class="hide_text">{{ title }}</span><ChevronDown :size="17" />
        <select aria-label="切换音乐库" :value="rootId || ''" @change="switchRoot(($event.target as HTMLSelectElement).value)">
          <option value="">全部音乐</option>
          <option v-for="root in library.roots" :key="root.id" :value="root.id">{{ library.names.get(root.id) }}</option>
        </select>
      </label>
      <p v-if="library.roots.length" class="stats">
        {{ tracks.length }} 首 · {{ lengthText(tracks) }} · {{ sizeText(totalSize) }}
      </p>
    </div>
    <div v-if="library.roots.length" class="tools">
      <button class="pill primary" :disabled="busy" aria-label="添加文件夹" title="添加文件夹" @click="pick"><FolderPlus /><span>添加文件夹</span></button>
      <button class="square" aria-label="选择音频文件" title="选择音频文件" :disabled="busy" @click="audio?.click()"><FileMusic /></button>
      <button class="square" aria-label="管理文件夹" title="管理文件夹" @click="manage = true"><FolderCog /></button>
    </div>
  </header>
  <input ref="folder" type="file" hidden webkitdirectory multiple @change="selectFiles" />
  <input ref="audio" type="file" hidden multiple accept=".mp3,.flac,.m4a,.wav,.ogg,.opus,.oga,.aac,.webm,.lrc,.jpg,.jpeg,.png,.webp,.gif" @change="selectFiles" />
  <div v-if="library.locked.size" class="notice">
    <FolderLock /> {{ library.locked.size }} 个文件夹需要重新授权
    <button class="pill" @click="manage = true">管理授权</button>
  </div>
  <p v-if="library.warning" role="status" class="notice">{{ library.warning }}</p>
  <p v-else-if="library.temporary.size" class="notice"><Info />临时导入的曲目仅在本次打开时可用，刷新后需重新选择。</p>
  <p v-if="library.problem && !manage" role="alert" class="notice problem">{{ library.problem }}</p>
  <section v-if="!library.roots.length && library.ready" class="welcome">
    <div class="sleeve" aria-hidden="true">
      <div class="record"></div>
      <div class="jacket"><AudioLines :stroke-width="1.4" /></div>
    </div>
    <h2>{{ busy ? '正在整理本地音乐' : '从你的音乐文件夹开始' }}</h2>
    <p v-if="!busy">自动识别子文件夹中的歌曲、专辑封面和歌词。<br />只读访问，音乐文件始终留在这台设备。</p>
    <div v-if="!busy" class="tools">
      <button class="pill primary" aria-label="添加文件夹" @click="pick"><FolderPlus />添加文件夹</button>
      <button class="pill" @click="audio?.click()"><FileMusic />选择音频文件</button>
    </div>
    <small v-if="!busy">{{ canPickDirectory() ? '支持 MP3、FLAC、M4A、WAV、OGG 等格式' : '当前浏览器仅支持临时导入，刷新后需重新选择。' }}</small>
  </section>
  <div v-if="library.progress && !manage" class="notice scan" role="status">
    <span class="hide_text">{{ library.progress.name }}</span>
    <progress :value="library.progress.total ? library.progress.done : undefined" :max="library.progress.total || 1"></progress>
    {{ library.progress.total ? library.progress.done + ' / ' + library.progress.total : '查找音频…' }}
    <button class="pill" @click="library.cancel">取消</button>
  </div>
  <el-dialog v-model="manage" class="local-dialog" title="管理文件夹" width="min(620px, 94vw)" append-to-body
    @closed="pending = settings = ''">
    <p>重新扫描可同步新增、变更和移除的歌曲。移除文件夹只清除本地索引和相关收藏、歌单记录，保留磁盘文件。</p>
    <div v-for="root in library.roots" :key="root.id" class="folder">
      <FolderLock v-if="library.locked.has(root.id)" />
      <Folder v-else />
      <div class="folder-meta">
        <strong>{{ library.names.get(root.id) }}</strong>
        <small>{{ root.tracks.length }} 首 · {{ library.temporary.has(root.id) ? '临时导入' : new Date(root.scannedAt).toLocaleString() }}</small>
        <small v-if="root.portable || root.autoRefresh">{{ [root.portable && '随库缓存', root.autoRefresh && '自动检查变动'].filter(Boolean).join(' · ') }}</small>
        <small v-if="root.skipped">跳过 {{ root.skipped }} 个无法读取的文件</small>
      </div>
      <button v-if="!(root.source instanceof Map)" class="square" :aria-label="'曲库设置 ' + library.names.get(root.id)"
        title="曲库设置" :aria-expanded="settings === root.id" @click="settings = settings === root.id ? '' : root.id; pending = ''">
        <Settings2 />
      </button>
      <button v-if="!(root.source instanceof Map)" :class="library.locked.has(root.id) ? 'pill' : 'square'" :disabled="busy"
        :aria-label="(library.locked.has(root.id) ? '重新授权 ' : '重新扫描 ') + library.names.get(root.id)" title="重新扫描"
        @click="refresh(root)">
        <template v-if="library.locked.has(root.id)">重新授权</template><RefreshCw v-else />
      </button>
      <button class="square" :aria-label="'移除 ' + library.names.get(root.id)" title="移除" :disabled="busy" @click="pending = root.id"><Trash2 /></button>
      <div v-if="pending === root.id" class="confirm">
        <button class="pill" @click="pending = ''">取消</button>
        <button class="pill problem" :disabled="busy" @click="forget(root.id)">确认移除</button>
      </div>
      <LibrarySettings v-if="settings === root.id" :root="root" @rebuild="refresh(root, true)" />
    </div>
    <p v-if="library.problem" role="alert" class="notice problem">{{ library.problem }}</p>
    <div v-if="library.progress" class="notice scan" role="status">
      <progress :value="library.progress.total ? library.progress.done : undefined" :max="library.progress.total || 1"></progress>
      {{ library.progress.done }} / {{ library.progress.total }}
      <button class="pill" @click="library.cancel">取消</button>
    </div>
    <template #footer>
      <button class="pill" :disabled="busy" @click="pick"><FolderPlus />添加其他文件夹</button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { AudioLines, ChevronDown, FileMusic, FolderCog, FolderLock, FolderPlus, Info, Folder, Trash2, RefreshCw, Settings2 } from '@lucide/vue'
import LibrarySettings from './LibrarySettings.vue'
import { ElMessage } from 'element-plus'
import { canPickDirectory, pickDirectory, isCancelled } from '@/services/files'
import { useLocalLibrary } from '@/stores/local'
import { sizeText, lengthText } from './catalog'
import type { LibraryRoot } from './types'

const library = useLocalLibrary()
const router = useRouter()
function switchRoot(root: string) {
  void router.push({ path: '/local', query: root ? { root } : {} })
}
const props = defineProps<{ rootId?: string }>()
const emit = defineEmits<{ added: [id: string] }>()
const settings = ref('')
const active = computed(() => library.byId.get(props.rootId || ''))
const title = computed(() => library.names.get(props.rootId || '') || (library.roots.length ? '全部音乐' : '本地音乐'))
const tracks = computed(() => active.value?.tracks ?? library.tracks)
const manage = ref(false)
const picking = ref(false)
const busy = computed(() => library.scanning || picking.value)
const totalSize = computed(() => tracks.value.reduce((sum, track) => sum + track.size, 0))
const pending = ref('')
const audio = ref<HTMLInputElement>()
const folder = ref<HTMLInputElement>()

function report(result: Awaited<ReturnType<typeof library.scan>>, added = false) {
  if (!result) return
  const reused = result.reused ? '，复用 ' + result.reused + ' 首' : ''
  const skipped = result.skipped ? '，跳过 ' + result.skipped + ' 个文件' : ''
  if (result.existing) ElMessage.info('已打开已有曲库，可重新扫描以检查变动')
  else ElMessage.success(result.cached ? '从随库缓存载入 ' + result.count + ' 首，可重新扫描以检查变动' : '扫描完成，共 ' + result.count + ' 首' + reused + skipped)
  if (added) {
    manage.value = false
    if (result.existing) switchRoot(result.id)
    else emit('added', result.id)
  }
}

async function pick() {
  if (!canPickDirectory()) return folder.value?.click()
  picking.value = true
  try {
    const source = await pickDirectory('read')
    if (source) report(await library.scan(source, source.name), true)
  } catch (error) {
    if (!isCancelled(error)) library.problem = '无法打开文件夹，请检查读取权限或使用“选择音频文件”。'
  } finally {
    picking.value = false
  }
}

async function selectFiles(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  if (files.length) report(await library.addFiles(files), true)
}

async function refresh(root: LibraryRoot, force = false) {
  pending.value = ''
  if (library.locked.has(root.id)) return library.reconnect(root)
  report(await library.refresh(root, true, force))
}
async function forget(id: string) {
  await library.remove(id)
  pending.value = ''
  if (!library.byId.has(id) && (!library.roots.length || id === props.rootId)) {
    manage.value = false
    emit('added', '')
  }
}
</script>

<style scoped>
.heading, .tools, .folder, .confirm { display: flex; align-items: center; gap: 9px; }
.heading { justify-content: space-between; margin-bottom: 22px; flex-wrap: wrap; }
.summary { min-width: 0; flex: 1; }
.switch { display: none; }
.folder .square[aria-expanded=true] { background: var(--surface-hover); color: var(--text-color); }
@media (max-width: 850px) {
  .summary:has(.switch) h1 { display: none; }
  .switch { position: relative; display: inline-flex; max-width: 100%; align-items: center; gap: 6px; font-size: 23px; font-weight: 700; }
  .switch svg { flex-shrink: 0; }
  .switch select { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
  .switch:focus-within { outline: 1px solid var(--accent); }
}
h1 { font-size: 29px; letter-spacing: -.7px; margin: 0; }
.stats { font-size: 13px; margin: 6px 0 0; color: var(--text-color-secondary); }
.welcome { text-align: center; padding: clamp(28px, 10vh, 160px) 0 20px; }
.welcome .tools { justify-content: center; flex-wrap: wrap; margin: 24px auto 15px; }
.welcome p, .local-dialog p { font-size: 14px; color: var(--text-color-secondary); line-height: 1.8; }
.welcome small, .folder-meta small { font-size: 12px; color: var(--text-color-tertiary); }
.welcome h2 { margin: 28px auto 9px; font-size: clamp(21px, 3vw, 27px); letter-spacing: -.6px; }
.sleeve { margin: auto; width: 176px; height: 124px; position: relative; isolation: isolate; }
.record, .jacket { position: absolute; box-shadow: 0 16px 28px -9px #0006; }
.record {
  right: 0; top: 0; width: 124px; aspect-ratio: 1; border-radius: 100%;
  background: radial-gradient(circle, #101113 3%, #f6ebcf 4% 17%, transparent 18%),
    repeating-radial-gradient(#ffffff12 0 1px, transparent 1px 3px), conic-gradient(#111116, #565658, #131317, #060606, #4c4c4f, #111116);
}
.jacket {
  left: 0; top: 4px; width: 118px; aspect-ratio: 1; border-radius: 10px; transform: rotate(-9deg);
  display: grid; place-items: center; color: #fff; background: linear-gradient(140deg, #afb5ba 0%, #757b82 43%, #292929 100%);
  box-shadow: inset 0 1px 2px #fff8, 0 15px 32px -12px #0009;
}
.jacket svg { width: 46%; height: 46%; }
.scan { justify-content: center; font-variant-numeric: tabular-nums; white-space: nowrap; }
progress { min-width: 40px; max-width: 230px; flex: 1; }
.folder { padding: 16px 0; border-bottom: 1px solid var(--bd-color); flex-wrap: wrap; }
.folder-meta { flex: 1; display: grid; gap: 5px; min-width: 60px; overflow-wrap: anywhere; }
.confirm { flex-basis: 100%; justify-content: flex-end; }
@media (max-width: 620px) {
  h1 { font-size: 24px; }
  .heading { margin-bottom: 16px; gap: 10px; }
  .heading .tools { gap: 3px; }
  .heading .pill { padding-inline: 11px; }
  .stats { font-size: 11px; }
  .welcome { padding-top: 6vh; }
  .welcome .pill { padding-inline: 12px; }
}
@media (max-width: 370px) {
  .heading .pill span { display: none; }
}
</style>
