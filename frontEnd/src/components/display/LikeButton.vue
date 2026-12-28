<template>
  <button class="heart" type="button" :aria-label="heartLabel(id)" :title="heartLabel(id)"
    :aria-pressed="likes.ids.has(id)" :disabled="likes.state === 'loading' || likes.pending.has(id)"
    @dblclick.stop @click.stop="toggleLike(id)">
    <app-icon v-if="likes.state === 'error'" name="refresh" size="18px" />
    <app-icon v-else name="heart" size="18px" :fill="likes.ids.has(id) ? 'currentColor' : 'none'" />
  </button>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { useLikesStore } from '@/stores/likes'

defineProps<{ id: number }>()
const likes = useLikesStore()

function heartLabel(id: number) {
  if (likes.state === 'error') return '重试加载喜欢列表'
  return likes.ids.has(id) ? '取消喜欢' : '喜欢'
}

async function toggleLike(id: number) {
  if (likes.state === 'error') return likes.load()
  try {
    await likes.toggle(id)
  } catch {
    ElMessage.error('未能更新喜欢状态，请稍后重试')
  }
}
</script>

<style scoped>
.heart {
  background: transparent;
  border: 0;
  padding: 0;
  display: grid;
  place-items: center;
  width: 24px;
  height: 30px;
  color: var(--text-color-secondary);
  font-size: 19px;
  cursor: pointer;
}
.heart:hover, .heart[aria-pressed="true"] { color: var(--danger); }
.heart:disabled { opacity: .6; cursor: wait; }
@media (max-width: 1030px) {
  .heart { width: 44px; height: 44px; }
}
</style>
