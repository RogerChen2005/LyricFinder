import type { Component } from 'vue'
import { defineAsyncComponent } from 'vue'

const tools: Record<string, Component> = {
  FolderLyric: defineAsyncComponent(() => import('./FolderLyric.vue')),
  FolderCover: defineAsyncComponent(() => import('./FolderCover.vue')),
  BatchCover: defineAsyncComponent(() => import('./BatchCover.vue')),
}

export default tools
