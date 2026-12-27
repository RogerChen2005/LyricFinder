<template>
  <el-dialog :model-value="true" :title="playlist ? '重命名歌单' : '新建歌单'" width="min(420px, 94vw)"
    append-to-body :before-close="close" :close-on-click-modal="false">
    <form @submit.prevent="save">
      <el-input v-model="name" placeholder="输入歌单名称" aria-label="歌单名称" maxlength="40"
        show-word-limit :disabled="busy" autofocus />
      <el-radio-group v-if="!playlist" v-model="privacy" :disabled="busy" aria-label="可见范围">
        <el-radio :value="10">私密</el-radio>
        <el-radio :value="0">公开</el-radio>
      </el-radio-group>
      <el-alert v-if="error" :title="error" type="error" :closable="false" />
    </form>
    <template #footer>
      <el-button :disabled="busy" @click="close">取消</el-button>
      <el-button type="primary" :loading="busy" :disabled="!valid" @click="save">
        {{ playlist ? '保存' : '创建' }}
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { playlistError, playlists } from '@/services/playlist.service'

const props = defineProps<{ playlist?: { id: number; name: string } }>()
const emit = defineEmits<{ close: []; saved: [id: number] }>()
const name = ref(props.playlist?.name ?? '')
const privacy = ref<0 | 10>(10)
const valid = computed(() => !!name.value.trim() && name.value.trim() !== props.playlist?.name)
const busy = ref(false)
const error = ref('')

function close() {
  if (!busy.value) emit('close')
}

async function save() {
  if (busy.value || !valid.value) return
  busy.value = true
  error.value = ''
  try {
    const value = name.value.trim()
    if (props.playlist) {
      await playlists.rename(props.playlist.id, value)
      ElMessage.success('已重命名')
      emit('saved', props.playlist.id)
    } else {
      const id = await playlists.create(value, privacy.value)
      ElMessage.success('已创建歌单')
      emit('saved', id)
    }
    emit('close')
  } catch (err) {
    error.value = playlistError(err)
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.el-radio-group, .el-alert { margin-top: 12px; }
</style>
