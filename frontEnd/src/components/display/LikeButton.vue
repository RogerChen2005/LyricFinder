<template>
  <button class="heart" type="button" :aria-label="heartLabel(id)" :title="heartLabel(id)"
    :aria-pressed="likes.ids.has(id)" :disabled="likes.state === 'loading' || likes.pending.has(id)"
    @dblclick.stop @click.stop="toggleLike(id)">
    <span v-if="likes.state === 'error'" aria-hidden="true">↻</span>
    <svg v-else viewBox="0 0 24 24" aria-hidden="true" width="18" height="18">
      <path d="M12 21C7 17 2 13 2 8a5.5 5.5 0 0 1 10-3 5.5 5.5 0 0 1 10 3c0 5-5 9-10 13Z"
        stroke="currentColor" stroke-width="1.8" :fill="likes.ids.has(id) ? 'currentColor' : 'none'" />
    </svg>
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
