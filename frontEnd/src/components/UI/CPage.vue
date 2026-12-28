<template>
  <Transition name="lyrics-view">
    <section v-if="visible" class="lyrics-view" :class="{ compact }" role="dialog" aria-modal="true" aria-label="正在播放"
      @keydown.esc.stop="visible = false">
      <div v-if="cover" class="cover-background" aria-hidden="true">
        <img :key="cover" :src="cover" alt="" @error="($event.target as HTMLImageElement).hidden = true" />
      </div>
      <button class="close" aria-label="关闭歌词" title="关闭歌词" @click="visible = false" ref="close">
        <app-icon name="down" size="26px" />
      </button>
      <div v-if="compact" class="switch" role="group" aria-label="播放页视图">
        <button :aria-pressed="!albumView" @click="albumView = false">歌词</button>
        <button :aria-pressed="albumView" @click="albumView = true">专辑</button>
      </div>
      <div class="details"><slot name="left" :compact="compact" :showAlbum="showAlbum" /></div>
      <div v-show="!showAlbum" class="words"><slot name="right" /></div>
      <div v-if="showAlbum" class="album-view">
        <img v-if="cover" :src="cover" alt="专辑封面" />
        <app-icon v-else name="disc" size="50%" />
      </div>
    </section>
  </Transition>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useMediaQuery } from '@/composables/useMediaQuery'

defineProps<{ cover?: string }>()
const visible = defineModel<boolean>('visible', { required: true })
const compact = useMediaQuery('(max-width: 700px), (max-width: 950px) and (max-height: 500px)')
const albumView = ref(false)
const showAlbum = computed(() => compact.value && albumView.value)
const close = ref<HTMLButtonElement>()
watch(visible, open => {
  if (open) close.value?.focus({ preventScroll: true })
  else document.getElementById('album-cover')?.focus({ preventScroll: true })
}, { flush: 'post' })
</script>

<style scoped>
.lyrics-view {
  position: fixed;
  inset: 0;
  z-index: 2003;
  display: grid;
  grid-template-columns: minmax(280px, min(33vw, 50vh, 540px)) minmax(0, 1fr);
  align-items: center;
  gap: clamp(40px, 9vw, 190px);
  padding: 0 clamp(36px, 9vw, 200px);
  color: white;
  background: linear-gradient(135deg, var(--dark-tint, #28282b), #090909 95%);
  overflow: auto;
}
.cover-background {
  position: absolute;
  inset: 0;
  z-index: -1;
  overflow: hidden;
  pointer-events: none;
}
.cover-background img {
  /* Extend the image past the edges so the blur stays full bleed. */
  position: absolute;
  inset: -72px;
  width: calc(100% + 144px);
  height: calc(100% + 144px);
  object-fit: cover;
  filter: blur(36px) saturate(1.25);
}
.cover-background::after {
  content: "";
  position: absolute;
  inset: 0;
  background: rgba(9,12,24,.45);
}
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active) {
  .cover-background { display: none; }
}
.lyrics-view-enter-active, .lyrics-view-leave-active { transition: opacity .24s ease, transform .32s cubic-bezier(.2,.7,.2,1); }
.lyrics-view-enter-from, .lyrics-view-leave-to { transform: translateY(24px); opacity: 0; }
.details { min-width: 0; padding: 48px 0 20px; }
.words { min-width: 0; height: 80vh; }
.close {
  position: absolute;
  inset: max(12px,env(safe-area-inset-top)) auto auto 18px;
  width: 42px;
  height: 42px;
  border: 0;
  border-radius: 50%;
  background: #ffffff0c;
  color: white;
  cursor: pointer;
}
.close:hover { background: #ffffff20; }
.compact {
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto minmax(110px, 1fr) auto;
  gap: 14px;
  padding: max(12px, env(safe-area-inset-top)) 6vw max(24px, env(safe-area-inset-bottom));
}
.compact .details { grid-row: 3; padding: 0; }
.compact .words, .album-view { grid-row: 2; height: 100%; min-height: 0; }
.compact .words { mask-image: linear-gradient(transparent, black 6%, black 94%, transparent); }
.switch {
  display: flex;
  justify-self: center;
  gap: 2px;
  background: #0003;
  border: 1px solid #ffffff24;
  padding: 3px;
  border-radius: 99px;
}
.switch button {
  border: 0;
  padding: 0 22px;
  min-height: 34px;
  font-size: 14px;
  font-weight: 500;
  color: #ffffffce;
  background: none;
  cursor: pointer;
  border-radius: 99px;
}
.switch button[aria-pressed=true] { color: white; background: #ffffff2b; font-weight: 650; }
.album-view {
  display: grid;
  place-items: center;
  container-type: size;
}
.album-view img {
  width: min(100cqw, 100cqh);
  aspect-ratio: 1;
  object-fit: cover;
  border-radius: 5%;
  box-shadow: 0 20px 48px #0005;
}
@media (max-height: 560px) and (orientation: landscape) {
  .lyrics-view:not(.compact) { padding: 0 5vw; gap: 5vw; grid-template-columns: minmax(225px, 41%) minmax(0,1fr); }
  .compact { gap: 6px; padding: 6px 6vw max(8px, env(safe-area-inset-bottom)); }
  .details { padding: 12px 0; }
  .close { inset: 8px auto auto max(12px, env(safe-area-inset-left)); width: 36px; height: 36px; }
}
</style>
