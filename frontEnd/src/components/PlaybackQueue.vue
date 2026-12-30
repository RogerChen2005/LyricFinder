<template>
  <CDrawer v-model:visible="visible">
    <section id="drawer">
      <header>
        <h2>播放列表</h2>
        <span class="count">{{ player.playlist.length }} 首</span>
        <button v-if="player.playlist.length" aria-label="清空播放列表" title="清空播放列表" @click="confirming = !confirming">
          <app-icon name="trash" size="19px" />
        </button>
        <button aria-label="关闭播放列表" title="关闭播放列表" @click="visible = false"><app-icon name="x" /></button>
      </header>
      <div v-if="confirming && player.playlist.length" class="confirm">
        <span>停止播放并清空列表？</span>
        <button @click="confirming = false">取消</button>
        <button @click="player.clear(); confirming = false">清空</button>
      </div>
      <div v-if="!player.playlist.length" class="empty">
        <app-icon name="playlist" size="46px" />
        播放列表为空
      </div>
      <ol v-else :start="first + 1" :style="listStyle" @scroll.passive="onScroll">
        <li v-for="{ row, index } in rows" :key="trackKey(row)" :class="{ current: index === player.position }"
          :aria-posinset="index + 1" :aria-setsize="player.playlist.length">
          <div class="art" aria-hidden="true">
            <LocalArt v-if="row.localKey" :track-key="row.localKey" />
            <img v-else-if="row.album.cover" :src="row.album.cover" alt="" loading="lazy" />
            <app-icon v-else name="disc" size="25px" />
            <div v-if="index === player.position" class="equalizer" :class="{ playing }"><i/><i/><i/><i/></div>
          </div>
          <div class="meta">
            <button :aria-label="'播放 ' + row.title" :aria-current="player.position === index"
              class="track-name hide_text" :title="row.title" @click="player.select(index)">{{ row.title }}</button>
            <div class="hide_text">
              <router-link v-if="row.localKey" :to="libraryLink(row.localKey)" class="local-badge" @click="navigate">本地</router-link>
              <template v-for="(artist, i) in row.artists" :key="artist.id">
                <span v-if="i"> / </span>
                <router-link :to="detailLink('artist', artist, row.localKey)" @click="navigate">{{ artist.name }}</router-link>
              </template>
              <template v-if="row.album.name">
                <span> · </span>
                <router-link :to="detailLink('album', row.album, row.localKey, row.localAlbumArtist)" @click="navigate">{{ row.album.name }}</router-link>
              </template>
            </div>
          </div>
          <button v-if="index !== player.position" :aria-label="'下一首播放 ' + row.title" title="下一首播放"
            @click="player.next(row)"><app-icon name="list-plus" size="19px" /></button>
          <button v-if="index === player.position" :aria-label="playing ? '暂停当前歌曲' : '播放当前歌曲'"
            :title="playing ? '暂停' : '播放'" @click="emit('toggle')"><app-icon :name="playing ? 'pause' : 'play'" size="18px" /></button>
          <button v-else :aria-label="'立即播放 ' + row.title" title="立即播放" @click="player.select(index)">
            <app-icon name="play" size="18px" />
          </button>
          <button class="remove" :aria-label="'移除 ' + row.title" title="从队列移除" @click="player.remove(index)">
            <app-icon name="x" size="19px" />
          </button>
        </li>
      </ol>
    </section>
  </CDrawer>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { detailLink, libraryLink, trackKey, usePlayerStore } from '@/stores/player'
import LocalArt from '@/local/LocalArt.vue'
import CDrawer from './UI/CDrawer.vue'

defineProps<{ playing: boolean }>()
const visible = defineModel<boolean>('visible', { required: true })
const emit = defineEmits<{ navigate: []; toggle: [] }>()
const player = usePlayerStore()
const confirming = ref(false)
// A folder can contain thousands of tracks. Include the current row on open
// so the drawer can scroll to it and keep several screens around the viewport.
const rowHeight = 68
const windowSize = 100
const anchor = ref(Math.max(player.position, 0))
const first = computed(() => Math.max(0, Math.min(anchor.value - 20, player.playlist.length - windowSize)))
const rows = computed(() => player.playlist.slice(first.value, first.value + windowSize)
  .map((row, offset) => ({ row, index: first.value + offset })))
const listStyle = computed(() => ({
  '--row-height': rowHeight + 'px',
  '--before': first.value * rowHeight + 'px',
  '--after': (player.playlist.length - first.value - rows.value.length) * rowHeight + 'px',
}))
function onScroll(event: Event) {
  anchor.value = Math.floor((event.currentTarget as HTMLElement).scrollTop / rowHeight)
}
watch(visible, open => {
  confirming.value = false
  if (open) anchor.value = Math.max(player.position, 0)
})

function navigate() {
  visible.value = false
  emit('navigate')
}
</script>

<style scoped>
#drawer { display: flex; flex-direction: column; height: 100%; color: white; }
header, .confirm, li { display: flex; align-items: center; }
header {
  padding: max(20px,env(safe-area-inset-top)) 16px 16px 24px;
  border-bottom: 1px solid #ffffff15;
}
h2 { margin: 0; font-size: 21px; letter-spacing: -.03em; }
.count { font-size: 13px; color: #ffffffa8; margin: 4px auto 0 10px; }
button {
  border: none;
  padding: 0;
  color: #ffffffbd;
  background: none;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  cursor: pointer;
}
header button { width: 40px; height: 40px; }
button:hover { color: white; background: #ffffff18; }
.remove:hover { color: #ff9399; }
.confirm { gap: 4px; padding: 10px 18px 10px 24px; font-size: 13px; background: #ffffff0b; }
.confirm span { margin-right: auto; }
.confirm button { width: auto; padding: 0 12px; border-radius: 12px; }
.confirm button:last-child { color: #ffacae; }
.empty { margin: auto; display: grid; gap: 16px; justify-items: center; font-size: 14px; color: #ffffffa8; }
ol { list-style: none; padding: 12px 10px calc(12px + env(safe-area-inset-bottom)); margin: 0; overflow: auto; overscroll-behavior: contain; overflow-anchor: none; }
ol::before, ol::after { content: ''; display: block; height: var(--before); }
ol::after { height: var(--after); }
li { box-sizing: border-box; height: calc(var(--row-height) - 2px); padding: 10px 6px 10px 12px; border-radius: 14px; margin-bottom: 2px; transition: background .18s; }
li:hover { background: #ffffff0a; }
li.current { background: #ffffff16; box-shadow: inset 0 0 0 1px #ffffff10; }
.art { position: relative; display: grid; flex: none; place-items: center; overflow: hidden;
  width: 46px; height: 46px; border-radius: 9px; background: #ffffff0d; color: #ffffff88; }
.art img { width: 100%; height: 100%; object-fit: cover; }
.meta { flex: 1; margin: 0 6px 0 12px; min-width: 0; font-size: 12px; color: #ffffffa6; }
.meta .track-name { display: block; max-width: 100%; height: auto; width: auto; text-align: left;
  color: #fff; background: none; border-radius: 2px; margin: 0 0 4px; font-size: 15px; font-weight: 600; }
a { color: inherit; text-decoration: none; }
a:hover, .track-name:hover { text-decoration: underline; color: white; }
.local-badge {
  margin-right: 6px; font-size: 10px; padding: 0 4px;
  border: 1px solid #ffffff42; border-radius: 4px; vertical-align: 1px;
}
.equalizer { position: absolute; inset: 0; display: flex; gap: 3px; align-items: center; justify-content: center; background: #0007; }
i { width: 3px; height: 16px; border-radius: 4px; background: white; }
i:nth-child(2) { height: 23px; animation-delay: -.5s; }
i:nth-child(3) { height: 13px; animation-delay: -.25s; }
i:nth-child(4) { height: 18px; animation-delay: -.65s; }
@media (prefers-reduced-motion: no-preference) {
  .playing i { animation-name: pulse; animation-duration: .7s; animation-iteration-count: infinite; animation-direction: alternate; }
}
@keyframes pulse { to { transform: scaleY(.28); } }
@media (max-width: 440px) {
  ol { padding-inline: 6px; }
  li { padding-inline: 8px 2px; }
  li button { width: 38px; height: 44px; }
  .meta { margin-left: 9px; }
}
</style>
