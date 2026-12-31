<template>
  <section class="conditions" aria-label="本地筛选条件">
    <div class="row presets" v-if="library.presets.length">
      <span v-for="preset in library.presets" :key="preset.name">
        <button @click="apply(preset)" class="hide_text" :title="preset.name">{{ preset.name }}</button>
        <button title="移除筛选方案" :aria-label="'移除筛选方案 ' + preset.name" @click="library.forgetPreset(preset.name)"><X :size="15" /></button>
      </span>
    </div>
    <div class="row">
      <select v-if="!rootId" v-model="model.root" aria-label="按文件夹筛选">
        <option value="">所有文件夹</option>
        <option v-for="folder in library.roots" :key="folder.id" :value="folder.id">{{ library.names.get(folder.id) }}</option>
      </select>
      <select v-model="model.format" aria-label="按格式筛选">
        <option value="">所有格式</option><option v-for="type in formats" :key="type">{{ type }}</option>
      </select>
      <select v-model="model.tag" aria-label="按标签筛选">
        <option value="">全部标签</option><option value="lyrics">有歌词</option><option value="noLyrics">缺少歌词</option>
        <option value="cover">有封面</option><option value="noCover">缺少封面</option>
        <option value="noAlbum">缺少专辑</option><option value="noArtist">缺少歌手</option>
        <option value="favorite">已收藏</option><option value="unplayed">从未播放</option>
      </select>
    </div>
    <label v-if="model.rules.length > 1" class="row">
      下面条件
      <select v-model="model.any" aria-label="条件关系">
        <option :value="false">全部满足</option><option :value="true">满足任意一项</option>
      </select>
    </label>
    <div class="row rule" v-for="(rule, index) in model.rules" :key="index">
      <select v-model="rule.field" :aria-label="'条件字段 ' + (index + 1)" @change="changeField(rule)">
        <option v-for="(label, key) in fields" :key="key" :value="key">{{ label }}</option>
      </select>
      <select v-model="rule.op" :aria-label="'条件运算 ' + (index + 1)">
        <option v-for="(label, key) in operations(rule.field)" :key="key" :value="key">{{ label }}</option>
      </select>
      <input v-if="!['empty', 'present', 'yes', 'no'].includes(rule.op)" :value="rule.value"
        :type="rule.field in numbers ? 'number' : 'text'" :min="rule.field in numbers ? 0 : undefined" step="any"
        :aria-label="'条件值 ' + (index + 1)" :placeholder="rule.field in numbers ? '数值' : '输入文字'"
        @input="rule.value = ($event.target as HTMLInputElement).value" />
      <button class="square" :aria-label="'删除条件 ' + (index + 1)" @click="model.rules.splice(index, 1)"><X /></button>
    </div>
    <div class="row controls">
      <button class="pill" @click="model.rules.push({field:'artist', op:'contains', value:''})"><Plus />添加条件</button>
      <button class="pill" @click="emit('reset')">重置</button>
      <button class="pill" :disabled="!enabled || model.rules.some(rule => !activeRule(rule))" @click="naming = true"><Bookmark />保存筛选</button>
      <span aria-live="polite">{{ count }} 首</span>
    </div>
    <form class="row" v-if="naming" @submit.prevent="save">
      <input v-model="name" placeholder="筛选方案名称" aria-label="筛选方案名称" maxlength="32" />
      <button class="pill" type="submit" :disabled="!name.trim()">{{ library.presets.some(p => p.name === name.trim()) ? '更新方案' : '保存方案' }}</button>
      <button type="button" class="square" aria-label="取消保存" @click="naming = false"><X /></button>
    </form>
  </section>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import { Bookmark, Plus, X } from '@lucide/vue'
import { useLocalLibrary } from '@/stores/local'
import { activeRule, fields, flags, numbers, operations, type Rule, type Preset, type Criteria } from './filters'

const props = defineProps<{ formats: string[]; count: number; enabled: boolean; rootId?: string }>()
const emit = defineEmits<{ reset: [] }>()
const model = defineModel<Criteria>({ required: true })
const library = useLocalLibrary()
const naming = ref(false)
const name = ref('')

function changeField(rule: Rule) {
  rule.op = rule.field in numbers ? 'gte' : rule.field in flags ? 'yes' : 'contains'
  rule.value = ''
}
function apply(preset: Preset) {
  const { criteria } = preset
  if (criteria.root && props.rootId && criteria.root !== props.rootId) return ElMessage.warning('此方案指定了其他音乐库，请先切换到全部音乐')
  if (criteria.root && !library.byId.has(criteria.root)) return ElMessage.warning('此方案的文件夹已移除，请重新设置筛选条件')
  model.value = { ...criteria, root: props.rootId ? '' : criteria.root, rules: criteria.rules.map(rule => ({ ...rule })) }
  library.query = preset.query
  name.value = preset.name
  naming.value = false
}
async function save() {
  if (!name.value.trim()) return
  if (library.temporary.has(model.value.root)) return ElMessage.warning('保存前请将临时目录改为所有文件夹')
  await library.savePreset({ name: name.value.trim(), criteria: model.value, query: library.query })
  naming.value = false
}
</script>

<style scoped>
.conditions { margin: 12px 0; padding: 16px; background: var(--surface); border: 1px solid var(--bd-color); border-radius: 14px; font-size: 13px; }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 9px; }
.row + .row { margin-top: 11px; }
.row select, .row input {
  font-size: 13px; height: 36px; padding: 0 10px; color: var(--text-color); border: 1px solid var(--bd-color-strong);
  background: var(--bg-color-solid); border-radius: 9px; min-width: 0; max-width: 100%; box-sizing: border-box;
}
.row input { flex: 1; max-width: 300px; }
.row .square { width: 32px; height: 32px; }
.row .pill { font-size: 13px; gap: 5px; height: 34px; padding: 0 12px; }
.controls span { margin-left: auto; color: var(--text-color-secondary); }
.presets span { display: flex; align-items: center; max-width: 100%; background: var(--accent-subtle); border-radius: 24px; padding-inline: 10px 4px; }
.presets button { padding: 6px 4px; }
.presets svg { vertical-align: middle; }
@media (max-width: 620px) {
  .conditions { padding: 10px; }
  .row { gap: 5px; }
  .row select, .row input { padding: 0 4px; font-size: 12px; }
  .rule { display: grid; grid-template-columns: minmax(80px, 1.45fr) minmax(62px, 1fr) minmax(58px, 1fr) 28px; }
  .rule .square { grid-column: 4; justify-self: end; }
  .controls .pill { padding-inline: 8px; font-size: 12px; }
  .controls .pill svg { width: 14px; }
}
</style>
