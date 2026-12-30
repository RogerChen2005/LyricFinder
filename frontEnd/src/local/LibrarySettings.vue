<template>
  <div class="library-settings">
    <label class="setting">
      <span>自动检查变动<small>下次打开曲库且有读取权限时，在后台增量扫描。</small></span>
      <input type="checkbox" aria-label="自动检查变动" :checked="!!root.autoRefresh" :disabled="busy" @change="configure('auto')" />
    </label>
    <label class="setting">
      <span>记住浏览位置<small>此浏览器的所有曲库共用。关闭后清除已记住的视图和筛选条件。</small></span>
      <input type="checkbox" aria-label="记住浏览位置" :checked="remember" @change="toggleMemory" />
    </label>
    <div class="setting">
      <span>随库缓存<small>{{ root.portable ? '已开启' : '已关闭' }} · {{ space }}</small></span>
      <button class="square" aria-label="重新统计缓存大小" title="重新统计缓存大小" :disabled="busy || locked" @click="measure"><RefreshCw /></button>
    </div>
    <p>开启后会在音乐文件夹的 <code>.lf_cache</code> 中保存曲目索引和浏览过的封面缩略图，方便换设备后直接读取。关闭后保留已有文件。</p>
    <p v-if="locked">请先重新授权此音乐库。</p>
    <div class="actions">
      <button class="pill primary" :disabled="busy || (locked && !root.portable)" @click="configure(root.portable ? 'disable' : 'enable')">
        {{ root.portable ? '关闭随库缓存' : '开启随库缓存' }}
      </button>
      <button class="pill" :disabled="busy || locked" @click="emit('rebuild')" title="忽略已有索引，重新读取所有音频的标签">重建索引</button>
      <button class="pill" :disabled="busy || locked || !bytes" @click="confirm = 'clear'">清理随库缓存</button>
    </div>
    <div v-if="root.portable || bytes" class="actions">
      <button v-if="root.portable" class="pill" :disabled="busy || locked || !lists.length" @click="confirm = 'save'">保存歌单到曲库</button>
      <button class="pill" :disabled="busy || locked" @click="restoreLists">导入随库歌单</button>
    </div>
    <div v-if="confirm" class="confirmation">
      <p v-if="confirm === 'clear'">将关闭并清除本目录的随库索引、缩略图和随库歌单。浏览器记录和音乐原件仍会保留。</p>
      <p v-else>将用 {{ lists.length }} 个本地歌单覆盖随库歌单，只保存属于此目录的曲目路径和歌单名。</p>
      <div class="actions">
        <button class="pill" :disabled="busy" @click="confirm = ''">取消</button>
        <button v-if="confirm === 'clear'" class="pill problem" :disabled="busy" @click="configure('clear')">确认清理缓存</button>
        <button v-else class="pill primary" :disabled="busy" @click="saveLists">确认保存歌单</button>
      </div>
    </div>
    <p v-if="message" role="status">{{ message }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RefreshCw } from '@lucide/vue'
import { useLocalLibrary } from '@/stores/local'
import { forgetViews } from './view-memory'
import { cacheSize } from './portable'
import { portableLists, writeLists } from './portable-lists'
import { requireWriteAccess } from './tool-scope'
import type { LibraryRoot } from './types'

const props = defineProps<{ root: LibraryRoot }>()
const emit = defineEmits<{ rebuild: [] }>()
const library = useLocalLibrary()
const confirm = ref<'' | 'save' | 'clear'>('')
const remember = ref(true)
try { remember.value = localStorage.getItem('lf:remember-view') !== '0' } catch { remember.value = false }
const bytes = ref<number>()
const message = ref('')
const loading = ref(false)
const busy = computed(() => library.scanning || loading.value)
const locked = computed(() => library.locked.has(props.root.id))
const lists = computed(() => portableLists(props.root, library.lists))
const space = computed(() => {
  const n = bytes.value
  if (n == null) return '未统计'
  if (!n) return '无缓存'
  return n < 1024 ** 2 ? Math.ceil(n / 1024) + ' KB' : (n / 1024 ** 2).toFixed(1) + ' MB'
})
let generation = 0
async function measure() {
  const step = ++generation
  const dir = props.root.source
  if (locked.value || dir instanceof Map) return
  const result = await cacheSize(dir).catch(() => undefined)
  if (step === generation) bytes.value = result
}
watch([() => props.root, locked], measure, { immediate: true })

function toggleMemory() {
  try {
    localStorage.setItem('lf:remember-view', remember.value ? '0' : '1')
    remember.value = !remember.value
    if (!remember.value) forgetViews()
  } catch {
    library.problem = '无法保存设置，请检查浏览器存储权限。'
  }
}
async function configure(action: Parameters<typeof library.configure>[1]) {
  message.value = ''
  confirm.value = ''
  if (await library.configure(props.root.id, action)) {
    if (action === 'clear') message.value = '随库缓存已清理。'
    if (action === 'enable') message.value = '已将索引写入 .lf_cache，封面缩略图会按需生成。'
  }
}
async function saveLists() {
  const dir = props.root.source
  if (dir instanceof Map || !props.root.portable || busy.value) return
  loading.value = true
  message.value = library.problem = ''
  try {
    await requireWriteAccess(dir)
    await writeLists(dir, lists.value)
    message.value = '已保存 ' + lists.value.length + ' 个随库歌单。'
    await measure()
  } catch (e) {
    library.problem = e instanceof Error ? e.message : '随库歌单保存失败'
  } finally {
    loading.value = false
    confirm.value = ''
  }
}
async function restoreLists() {
  message.value = library.problem = ''
  loading.value = true
  try {
    const count = await library.importLists(props.root)
    message.value = count ? '已导入 ' + count + ' 个歌单，跳过同名歌单。' : '未找到可导入的新歌单。'
  } catch {
    library.problem = '无法读取随库歌单，请检查文件及权限。'
  } finally { loading.value = false }
}
</script>

<style scoped>
.library-settings {
  flex-basis: 100%; min-width: 0; border: 1px solid var(--bd-color); background: var(--surface);
  padding: 16px; border-radius: 15px; font-size: 14px; line-height: 1.6;
}
.setting { display: flex; align-items: center; gap: 14px; justify-content: space-between; }
.setting + .setting { border-top: 1px solid var(--bd-color); margin-top: 12px; padding-top: 12px; }
.setting span { font-weight: 600; }
.setting small, p { display: block; color: var(--text-color-secondary); font-size: 13px; font-weight: 400; margin: 4px 0 0; }
.setting input { flex-shrink: 0; width: 18px; height: 18px; accent-color: var(--accent); }
.actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 13px; }
.actions .pill { font-size: 13px; height: 34px; padding-inline: 12px; }
.confirmation { padding-top: 10px; margin-top: 16px; border-top: 1px solid var(--bd-color); }
</style>
