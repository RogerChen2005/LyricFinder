<template>
  <section class="tag-editor">
    <h1>编辑音乐标签</h1>
    <form v-if="!preview" @submit.prevent="inspect">
      <p>仅在本机处理。勾选要修改的字段，编辑内容时会自动勾选。勾选后留空表示清除。</p>
      <fieldset :disabled="busy">
        <div v-for="key in tagKeys" :key="key" class="field" :class="{ active: enabled.includes(key) }">
          <label>
            <input type="checkbox" :aria-label="'修改 ' + tagLabels[key]" v-model="enabled" :value="key" />
            {{ tagLabels[key] }}
          </label>
          <input v-model="draft[key]" type="text" :aria-label="tagLabels[key]" :maxlength="key === 'year' ? 4 : 512"
            :inputmode="key === 'year' ? 'numeric' : 'text'" autocomplete="off"
            :placeholder="enabled.includes(key) ? '将清除' : placeholders[key]"
            @input="enable(key)" />
        </div>
      </fieldset>
      <p>支持 MP3、FLAC、M4A、WAV、OGG 和 Opus。单个文件最大 256 MB。</p>
      <div v-if="!busy" class="actions">
        <button type="button" :disabled="!enabled.length" @click="reset">重置</button>
        <button type="submit" class="apply" :disabled="!enabled.length"><ListChecks :size="16" />预览更改</button>
      </div>
    </form>
    <template v-else>
      <p>更改 {{ preview.rows.length }} 首 · 无变化 {{ preview.unchanged }} 首 · 跳过 {{ preview.skipped.length }} 首</p>
      <details v-if="preview.skipped.length">
        <summary>查看跳过的文件</summary>
        <p v-for="item in preview.skipped" :key="item">{{ item }}</p>
      </details>
      <ul v-if="preview.rows.length">
        <li v-for="row in preview.rows" :key="row.path">
          <strong>{{ row.path }}</strong>
          <span v-if="row.done" class="success">已写入</span>
          <span v-else-if="row.error" class="failure">{{ row.error }}</span>
          <div v-for="(value, key) in row.changes" :key="key" class="difference">
            <span>{{ tagLabels[key] }}</span><span>{{ row.before[key] || '空' }}</span>
            <ArrowRight :size="14" /><span :class="{ failure: !value }">{{ value || '清除' }}</span>
          </div>
        </li>
      </ul>
      <template v-if="!busy && !finished">
        <p v-if="preview.rows.length">确认后将在「{{ scope.directory.name }}」内按原目录结构备份并校验全部待改文件，再逐首写入。请预留至少 {{ backupMb }} MB 备份空间及额外临时空间。</p>
        <div class="actions">
          <button @click="preview = undefined; message = error = ''">返回修改</button>
          <button v-if="preview.rows.length" class="apply" @click="save"><ShieldCheck :size="16" />确认备份并替换</button>
        </div>
      </template>
    </template>
    <p v-if="busy" role="status" class="actions">{{ progress }}<button @click="operation?.abort()">停止</button></p>
    <p v-if="message" role="status">{{ message }}</p>
    <p v-if="error" role="alert" class="failure">{{ error }}</p>
    <p v-if="backup" class="success">备份位置　{{ scope.directory.name }}/{{ backup }}</p>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import { ArrowRight, ListChecks, ShieldCheck } from '@lucide/vue'
import type { ToolScope } from './tool-scope'
import { previewTags, saveTags, selectedTags, tagKeys, tagLabels, type TagKey, type TagValues } from './tags'

const props = defineProps<{ scope: ToolScope }>()
const emit = defineEmits<{ changed: [paths: string[]]; writing: [busy: boolean] }>()
const initial = {} as TagValues
const placeholders = {} as TagValues
for (const key of tagKeys) {
  const first = props.scope.tracks[0]?.[key]
  const mixed = props.scope.tracks.some(t => t[key] !== first)
  initial[key] = mixed ? '' : String(first ?? '')
  placeholders[key] = mixed ? '多个值' : '未填写'
}
const draft = ref({ ...initial })
const enabled = ref<TagKey[]>([])
const operation = shallowRef<AbortController>()
const busy = computed(() => !!operation.value)
const preview = ref<Awaited<ReturnType<typeof previewTags>>>()
const backupMb = computed(() => Math.ceil((preview.value?.rows.reduce((sum, r) => sum + r.file.size, 0) || 0) / 1048576))
const backup = ref('')
const finished = ref(false)
const progress = ref('')
const report = (text: string) => { progress.value = text }
const error = ref('')
const message = ref('')
onBeforeUnmount(() => operation.value?.abort())

function enable(key: TagKey) {
  if (!enabled.value.includes(key)) enabled.value.push(key)
}

function reset() {
  enabled.value = []
  draft.value = { ...initial }
  error.value = message.value = ''
}

async function inspect() {
  if (!enabled.value.length || busy.value) return
  const controller = new AbortController()
  operation.value = controller
  error.value = message.value = ''
  try {
    const patch = selectedTags(draft.value, enabled.value)
    preview.value = await previewTags(props.scope, patch, controller.signal, report)
  } catch (e) {
    if (!controller.signal.aborted) error.value = e instanceof Error ? e.message : '无法读取标签'
  } finally {
    operation.value = undefined
  }
}

async function save() {
  const rows = preview.value?.rows
  if (!rows?.length || busy.value || finished.value) return
  const controller = new AbortController()
  operation.value = controller
  emit('writing', true)
  error.value = message.value = ''
  progress.value = '等待写入权限…'
  try {
    await saveTags(props.scope.directory, rows, controller.signal, report, name => { backup.value = name })
  } catch (e) {
    if (controller.signal.aborted) message.value = '已停止，已写入的文件和备份会保留。'
    else error.value = e instanceof Error ? e.message : '无法写入标签'
  } finally {
    const count = rows.filter(row => row.done).length
    const failed = rows.filter(row => row.error).length
    if (!controller.signal.aborted && !error.value) message.value = '已写入 ' + count + ' 首，失败 ' + failed + ' 首'
    if (count) {
      finished.value = true
      emit('changed', rows.filter(row => row.done).map(row => row.path))
    }
    operation.value = undefined
    emit('writing', false)
  }
}
</script>

<style scoped>
.tag-editor { padding: 4px; max-width: 760px; margin: auto; overflow-wrap: anywhere; }
h1 { margin: 0 0 10px; }
p, details, .difference { color: var(--text-color-secondary); font-size: 13px; line-height: 1.65; }
p { margin: 12px 0; }
fieldset { border: 0; min-width: 0; padding: 0; margin: 18px 0; display: grid; gap: 14px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
.field { display: grid; gap: 6px; min-width: 0; }
label, button, .actions { display: flex; align-items: center; gap: 8px; }
label, button, summary { cursor: pointer; }
input[type=checkbox] { margin: 0; width: 16px; height: 16px; accent-color: var(--text-color); }
button, input[type=text] { padding: 10px 12px; border: 1px solid var(--bd-color); color: inherit; font: inherit; background: var(--surface); border-radius: 10px; min-width: 0; }
.active input[type=text] { border-color: var(--bd-color-strong); }
button:disabled { opacity: .45; cursor: default; }
button:hover:not(:disabled) { background: var(--surface-hover); }
.actions { justify-content: flex-end; flex-wrap: wrap; }
button.apply { background: var(--text-color); color: var(--bg-color-solid); font-weight: 600; }
button.apply:hover:not(:disabled) { background: var(--text-color); opacity: .85; }
ul { margin: 12px 0; padding: 0 14px; max-height: 30vh; overflow: auto; border-radius: 12px; background: var(--surface); }
li { list-style: none; padding: 12px 0; }
li + li { border-top: 1px solid var(--bd-color); }
strong { margin-right: 10px; }
.difference { display: grid; grid-template-columns: 4em 1fr 14px 1fr; align-items: center; gap: 8px; margin-top: 6px; }
.difference span:last-child { color: var(--text-color); }
.success { color: var(--success); }
.failure, .difference span.failure { color: var(--danger); }
@media (max-width: 580px) {
  fieldset { grid-template-columns: 1fr; gap: 8px; }
  .field { grid-template-columns: 6em minmax(0, 1fr); }
}
</style>
