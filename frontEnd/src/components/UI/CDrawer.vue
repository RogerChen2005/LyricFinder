<template>
  <Transition name="slide" @enter="open" @after-leave="restoreFocus">
    <dialog v-if="visible" class="queue-sheet" aria-label="播放列表"
      @cancel.prevent="visible = false" @click.self="outside">
      <div class="sheet-body">
        <slot />
      </div>
    </dialog>
  </Transition>
</template>

<script setup lang="ts">
const visible = defineModel<boolean>('visible', { required: true })
let trigger: HTMLElement | null

function open(el: Element) {
  trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const dialog = el as HTMLDialogElement
  dialog.showModal()
  dialog.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' })
}

function outside(event: MouseEvent) {
  const rect = (event.currentTarget as HTMLDialogElement).getBoundingClientRect()
  if (event.clientX < rect.left || event.clientX > rect.right ||
      event.clientY < rect.top || event.clientY > rect.bottom) visible.value = false
}

function restoreFocus() {
  trigger?.focus({ preventScroll: true })
  trigger = null
}
</script>

<style scoped>
.queue-sheet {
  position: fixed;
  inset: 0 0 0 auto;
  margin: 0;
  padding: 0;
  width: min(440px, 100vw);
  height: 100%;
  max-width: none;
  max-height: none;
  box-sizing: border-box;
  color: white;
  background: var(--queue-glass);
  -webkit-backdrop-filter: var(--glass-filter);
  backdrop-filter: var(--glass-filter);
  border: 0;
  border-left: 1px solid #ffffff24;
  box-shadow: -18px 0 70px #0004;
}
.sheet-body { height: 100%; }
.queue-sheet::backdrop { background: #0004; }
.slide-enter-active, .slide-leave-active { transition: transform .32s cubic-bezier(.22,.78,.17,1); }
.slide-leave-active { transition-duration: .22s; }
.slide-enter-from, .slide-leave-to { transform: translateX(100%); }
</style>
