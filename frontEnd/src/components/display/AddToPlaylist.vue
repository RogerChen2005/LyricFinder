<template>
  <el-dialog :model-value="true" title="添加到歌单" width="min(440px, 94vw)" append-to-body
    :before-close="close" :close-on-click-modal="false">
    <p class="target">将《{{ song.title }}》添加到</p>
    <div v-loading="loading" class="options">
      <el-alert v-if="error" :title="error" type="error" :closable="false" />
      <el-button v-if="error && !items.length" @click="load">重试</el-button>
      <p v-if="!loading && !error && !items.length">暂无可编辑的歌单，请先创建一个歌单。</p>
      <button v-for="item in items" :key="item.id" :disabled="busy" class="option" @click="add(item.id)">
        <img v-if="item.img_url" :src="item.img_url" loading="lazy" alt="" />
        <span>{{ item.list_name }}</span>
        <small>{{ item.count }} 首</small>
      </button>
    </div>
    <template #footer>
      <el-button :disabled="busy" @click="close">取消</el-button>
      <el-button :disabled="busy" type="primary" plain @click="creating = true">新建歌单</el-button>
    </template>
    <PlaylistNameDialog v-if="creating" @saved="created" @close="creating = false" />
  </el-dialog>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { playlistError, playlists, type LibraryItem } from '@/services/playlist.service'
import PlaylistNameDialog from './PlaylistNameDialog.vue'

const props = defineProps<{ song: { id: number; title: string }; exclude?: number }>()
const emit = defineEmits<{ close: [] }>()
const items = ref<LibraryItem[]>([])
const loading = ref(false)
const busy = ref(false)
const creating = ref(false)
const error = ref('')
const controller = new AbortController()

function close() {
  if (!busy.value) emit('close')
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const list = await playlists.mine(controller.signal)
    items.value = list.filter(item => item.owned && !item.special && item.id !== props.exclude)
  } catch (err) {
    if (!controller.signal.aborted) error.value = playlistError(err)
  } finally {
    loading.value = false
  }
}

async function add(id: number) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await playlists.track(id, props.song.id, 'add')
    ElMessage.success('已添加到歌单')
    emit('close')
  } catch (err) {
    error.value = playlistError(err)
  } finally {
    busy.value = false
  }
}

async function created(id: number) {
  await add(id)
  if (error.value) {
    const message = error.value
    await load()
    error.value = message
  }
}

onMounted(load)
onUnmounted(() => controller.abort())
</script>

<style scoped>
.target { margin: 0 0 12px; }
.options { max-height: 44vh; min-height: 80px; overflow: auto; }
.option {
  display: flex;
  gap: 10px;
  align-items: center;
  padding: 10px;
  width: 100%;
  min-height: 48px;
  background: transparent;
  border-radius: var(--radius-sm);
  border: 0;
  color: var(--text-color);
  cursor: pointer;
}
.option:disabled { opacity: .6; cursor: wait; }
.option:hover { background: var(--accent-subtle); }
.option img { width: 36px; height: 36px; border-radius: 6px; }
.option span { text-overflow: ellipsis; overflow: hidden; white-space: nowrap; }
.option small { margin-left: auto; color: var(--text-color-secondary); white-space: nowrap; }
.el-alert { margin-bottom: 8px; }
</style>
