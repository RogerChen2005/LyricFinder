<template>
  <div class="controls" :class="{ large }">
    <button class="mode" aria-label="切换播放模式" :title="modes[mode].label" @click="cycle">
      <app-icon :name="modes[mode].icon" />
    </button>
    <button aria-label="上一首" title="上一首" :disabled="!available" @click="emit('previous')">
      <app-icon name="previous" size="24px" />
    </button>
    <button class="primary" :aria-label="playing ? '暂停' : '播放'" :title="playing ? '暂停' : '播放'"
      :disabled="!available" @click="emit('toggle')">
      <app-icon :name="playing ? 'pause' : 'play'" size="22px" />
    </button>
    <button aria-label="下一首" title="下一首" :disabled="!available" @click="emit('next')">
      <app-icon name="next" size="24px" />
    </button>
    <button class="queue" aria-label="播放队列" title="播放列表" aria-haspopup="dialog" @click="emit('queue')">
      <app-icon name="playlist" />
    </button>
  </div>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'

defineProps<{ available: boolean; playing: boolean; large?: boolean }>()
const mode = defineModel<number>('mode', { required: true })
const emit = defineEmits<{ previous: []; next: []; toggle: []; queue: [] }>()
const modes = [
  { label: '列表循环', icon: 'repeat' },
  { label: '单曲循环', icon: 'once' },
  { label: '随机播放', icon: 'shuffle' },
]
function cycle() {
  mode.value = (mode.value + 1) % modes.length
  ElMessage.info(modes[mode.value].label)
}
</script>

<style scoped>
.controls { display: flex; align-items: center; justify-content: center; gap: clamp(6px, 1vw, 16px); }
button {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: white;
  cursor: pointer;
  transition: transform .16s, background .16s;
}
button:hover:enabled { background: #ffffff1c; }
button:active:enabled { transform: scale(.9); }
button:disabled { cursor: default; opacity: .5; }
.mode, .queue { color: #ffffffbf; }
.primary { color: #101011; background: white; box-shadow: 0 4px 18px #0003; }
.primary:hover:enabled { background: #efefef; transform: scale(1.05); }
.large { justify-content: space-between; gap: 0; }
.large button { width: 44px; height: 44px; }
.large .primary { width: clamp(52px, 7.2vh, 72px); height: auto; aspect-ratio: 1; }
.large .primary svg { width: 49%; height: 49%; }
.large button:not(.mode,.queue,.primary) svg { width: 30px; height: 30px; }
@media (max-width: 700px) {
  .controls:not(.large) { gap: 0; }
  .controls:not(.large) .mode { display: none; }
  .controls:not(.large) button { width: 36px; height: 38px; }
  .controls:not(.large) .primary { width: 34px; height: 34px; }
}
@media (max-height: 560px) and (orientation: landscape) {
  .large .primary { width: 44px; }
  .large button { width: 38px; }
}
</style>
