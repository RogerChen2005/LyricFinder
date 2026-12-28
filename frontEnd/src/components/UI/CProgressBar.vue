<template>
  <input type="range" class="c-progress-bar" aria-label="播放进度" :aria-valuetext="timeLabel"
    :value="modelValue" min="0" :max="max || 1" :disabled="!max" step="0.1"
    :style="{ '--progress': max ? Math.min(100, modelValue / max * 100) + '%' : '0%' }"
    @input="$emit('update:modelValue', Number(($event.target as HTMLInputElement).value))" />
</template>

<script setup lang="ts">
defineProps<{ modelValue: number; max: number; timeLabel: string }>()
defineEmits<{ 'update:modelValue': [value: number] }>()
</script>

<style scoped>
.c-progress-bar {
  --rail: var(--track-height, 6px);
  width: 100%;
  min-width: 0;
  margin: 0;
  height: 24px;
  appearance: none;
  background: transparent;
  cursor: pointer;
  accent-color: white;
}
.c-progress-bar:disabled { cursor: default; }
.c-progress-bar::-webkit-slider-runnable-track {
  height: var(--rail);
  border-radius: 999px;
  background: linear-gradient(to right, white var(--progress), #ffffff38 var(--progress));
}
.c-progress-bar::-moz-range-track {
  height: var(--rail);
  background: #ffffff38;
  border-radius: 999px;
}
.c-progress-bar::-moz-range-progress {
  height: var(--rail);
  border-radius: 999px;
  background: white;
}
.c-progress-bar::-webkit-slider-thumb {
  appearance: none;
  margin-top: calc((var(--rail) - 14px) / 2);
  width: 14px;
  height: 14px;
  background: white;
  border-radius: 50%;
  opacity: 0;
  transition: opacity .15s;
}
.c-progress-bar::-moz-range-thumb {
  width: 14px;
  height: 14px;
  background: white;
  border: 0;
  border-radius: 50%;
  opacity: 0;
  transition: opacity .15s;
}
.c-progress-bar:enabled:is(:hover,:focus-visible,:active)::-webkit-slider-thumb { opacity: 1; }
.c-progress-bar:enabled:is(:hover,:focus-visible,:active)::-moz-range-thumb { opacity: 1; }
</style>
