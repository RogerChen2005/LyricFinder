<template>
  <span ref="box" class="local-art" aria-hidden="true">
    <img v-if="src" :src="src" alt="" @error="src = ''" />
    <Disc3 v-else :stroke-width="1.4" />
  </span>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { Disc3 } from '@lucide/vue'
import { useLocalLibrary } from '@/stores/local'

const props = defineProps<{ trackKey: string }>()
const library = useLocalLibrary()
const box = ref<HTMLSpanElement>()
const src = ref('')
const visible = ref(false)
let observer: IntersectionObserver | undefined
onMounted(() => {
  if (!box.value || typeof IntersectionObserver === 'undefined') {
    visible.value = true
    return
  }
  observer = new IntersectionObserver(([entry]) => { visible.value = entry.isIntersecting }, { rootMargin: '100px' })
  observer.observe(box.value)
})
onUnmounted(() => observer?.disconnect())

watch([() => props.trackKey, () => {
  if (!visible.value) return
  const track = library.byKey.get(props.trackKey)
  if (track?.hasCover && !library.locked.has(track.rootId)) return library.byId.get(track.rootId)
}], async ([key, root], _, cleanup) => {
  src.value = ''
  if (!root) return
  let cancelled = false
  let url = ''
  cleanup(() => {
    cancelled = true
    if (url) URL.revokeObjectURL(url)
  })
  const blob = await library.thumbnail(key).catch(() => undefined)
  if (blob && !cancelled) src.value = url = URL.createObjectURL(blob)
})
</script>

<style scoped>
.local-art {
  width: 100%; height: 100%; display: grid; place-items: center; overflow: hidden;
  background: linear-gradient(135deg, var(--surface-hover), var(--accent-subtle)), var(--bg-color-solid);
  color: var(--text-color-tertiary);
}
.local-art svg { width: 55%; height: 55%; max-width: 72px; max-height: 72px; }
.local-art img { width: 100%; height: 100%; object-fit: cover; min-width: 0; min-height: 0; }
</style>
