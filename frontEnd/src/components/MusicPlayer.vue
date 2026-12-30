<template>
  <audio ref="audioEl" :src="url || undefined" @loadedmetadata="showLong" @timeupdate="getCurr"
    @play="playing = true" @playing="recordPlay" @pause="playing = false" @ended="ended" @error="audioError" />

  <section id="player" aria-label="播放器" :inert="fullscreen">
    <div class="now">
      <button id="album-cover" class="cover" aria-label="打开歌词" title="打开歌词"
        :disabled="!player.song" @click="fullscreen = true">
        <img v-if="album?.cover" :src="album.cover" alt="" />
        <app-icon v-else name="disc" size="32px" />
        <span><app-icon name="expand" size="19px" /></span>
      </button>
      <div class="info">
        <div class="hide_text title" :title="player.song?.title">{{ player.song?.title || '未播放歌曲' }}</div>
        <div v-if="player.song" class="hide_text byline">
          <router-link v-if="localKey" :to="libraryLink(localKey)" class="local-badge">本地</router-link>
          <template v-for="(artist, i) in player.song.artists" :key="artist.id">
            <span v-if="i"> / </span>
            <router-link :to="detailLink('artist', artist, localKey)">{{ artist.name }}</router-link>
          </template>
        </div>
        <div v-else class="byline">LyricFinder</div>
      </div>
      <button v-if="localKey" class="heart" :aria-label="favoriteLabel" :title="favoriteLabel"
        :aria-pressed="favorite" @click="local.toggleFavorite(localKey)">
        <app-icon name="heart" size="18px" :fill="favorite ? 'currentColor' : 'none'" />
      </button>
      <LikeButton v-else-if="session.loggedIn && player.song" :id="player.song.id" />
    </div>
    <div class="transport">
      <PlaybackControls v-model:mode="mode" :playing="playing" :available="!!player.playlist.length"
        @toggle="plays" @previous="prev" @next="next" @queue="queueOpen = true" />
      <div class="timeline">
        <time>{{ elapsed }}</time>
        <CProgressBar :model-value="current" :max="duration" :time-label="timeLabel" @update:model-value="seek" />
        <time>{{ total }}</time>
      </div>
    </div>
    <div class="extras">
      <button v-if="!localKey" class="action" aria-label="添加到下载队列" title="添加到下载队列"
        :disabled="!player.song" @click="download"><app-icon name="download" size="20px" /></button>
      <button class="action" :aria-label="volume ? '静音' : '取消静音'" :title="volume ? '静音' : '取消静音'"
        @click="toggleMute"><app-icon :name="volume ? 'volume' : 'muted'" size="20px" /></button>
      <input type="range" min="0" max="1" step="0.01" aria-label="音量" v-model.number="volume" />
    </div>
  </section>

  <CPage v-model:visible="fullscreen" :cover="album?.cover">
    <template #left="{ compact, showAlbum }">
      <div class="full-now" :class="{ compact }">
        <div v-if="!compact" class="cover full-art">
          <img v-if="album?.cover" :src="album.cover" alt="" />
          <app-icon v-else name="disc" size="40%" />
        </div>
        <div class="details">
          <img v-if="compact && !showAlbum && album?.cover" class="thumbnail" :src="album.cover" alt="" />
          <div class="info">
            <h1 class="hide_text" :title="player.song?.title">{{ player.song?.title }}</h1>
            <div class="byline hide_text">
              <router-link v-if="localKey" :to="libraryLink(localKey)" class="local-badge" @click="fullscreen = false">本地</router-link>
              <template v-for="(artist, i) in player.song?.artists" :key="artist.id">
                <span v-if="i"> / </span>
                <router-link :to="detailLink('artist', artist, localKey)" @click="fullscreen = false">{{ artist.name }}</router-link>
              </template>
              <template v-if="album?.name">
                <span> · </span>
                <router-link :to="detailLink('album', album, localKey, player.song?.localAlbumArtist)" @click="fullscreen = false">{{ album.name }}</router-link>
              </template>
            </div>
          </div>
          <button v-if="localKey" class="heart" :aria-label="favoriteLabel" :title="favoriteLabel"
            :aria-pressed="favorite" @click="local.toggleFavorite(localKey)">
            <app-icon name="heart" size="18px" :fill="favorite ? 'currentColor' : 'none'" />
          </button>
          <LikeButton v-else-if="session.loggedIn && player.song" :id="player.song.id" />
          <button v-if="!localKey" class="action" aria-label="添加到下载队列" title="添加到下载队列" @click="download">
            <app-icon name="download" />
          </button>
        </div>
        <div class="full-timeline">
          <CProgressBar :model-value="current" :max="duration" :time-label="timeLabel" @update:model-value="seek" />
          <time>{{ elapsed }}</time><time>{{ total }}</time>
        </div>
        <PlaybackControls large v-model:mode="mode" :playing="playing" :available="!!player.playlist.length"
          @toggle="plays" @previous="prev" @next="next" @queue="queueOpen = true" />
      </div>
    </template>
    <template #right>
      <div id="lyrics" ref="lyricsEl">
        <div v-if="lyricStatus" class="status">{{ lyricStatus }}</div>
        <div v-else-if="!lyrics.lines.length" class="plain-lyrics">{{ lyrics.untimed.join('\n') }}</div>
        <button v-for="(line, index) in lyrics.lines" :key="line.timeMs" class="lyric"
          :class="{ 'current-lyric': index === active }" @click="seekAndPlay(line.timeMs / 1000)">
          <span>{{ line.original.join('\n') }}</span>
          <span v-if="line.translation.length" class="translation">{{ line.translation.join('\n') }}</span>
        </button>
      </div>
    </template>
  </CPage>

  <PlaybackQueue v-model:visible="queueOpen" :playing="playing" @toggle="plays" @navigate="fullscreen = false" />
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useSessionStore } from '@/stores/session'
import { useLikesStore } from '@/stores/likes'
import { ElMessage } from 'element-plus'
import { useAppStore } from '@/stores'
import { detailLink, libraryLink, usePlayerStore } from '@/stores/player'
import { useLocalLibrary } from '@/stores/local'
import { useMediaQuery } from '@/composables/useMediaQuery'
import { usePlayback } from '@/composables/usePlayback'
import { activeLine } from '@/utils/lrc'
import PlaybackQueue from './PlaybackQueue.vue'
import PlaybackControls from './PlaybackControls.vue'
import LikeButton from './display/LikeButton.vue'
import CPage from './UI/CPage.vue'
import CProgressBar from './UI/CProgressBar.vue'

const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
const session = useSessionStore()
const likes = useLikesStore()
const store = useAppStore()
const player = usePlayerStore()
const local = useLocalLibrary()
const localKey = computed(() => player.song?.localKey)
const favorite = computed(() => !!localKey.value && local.isFavorite(localKey.value))
const favoriteLabel = computed(() => favorite.value ? '取消本地收藏' : '收藏本地歌曲')
const lyricsEl = ref<HTMLElement>()
const audioEl = ref<HTMLAudioElement>()
const current = ref(0)
const duration = ref(0)
const playing = ref(false)
const queueOpen = ref(false)
const mode = ref(0)
const fullscreen = defineModel<boolean>('fullscreen', { required: true })
const volume = ref(1)
let lastVolume = 1
const elapsed = computed(() => toTime(current.value))
const total = computed(() => toTime(duration.value))
const timeLabel = computed(() => elapsed.value + ' / ' + total.value)
const { url, album, error, lyrics, lyricStatus } = usePlayback(fullscreen, () => store.settings.quality || 'exhigh')
const active = computed(() => activeLine(lyrics.value.lines, current.value * 1000))

watch(volume, value => {
    if (audioEl.value) audioEl.value.volume = value
    if (value > 0) lastVolume = value
})

function toggleMute() {
    volume.value = volume.value ? 0 : lastVolume
}

function download() {
    if (player.song && !localKey.value) store.queue.add(player.song)
}

let recordedRevision = -1
function recordPlay() {
    if (!localKey.value || player.revision === recordedRevision ||
        !url.value || audioEl.value?.currentSrc !== url.value) return
    recordedRevision = player.revision
    local.played(localKey.value)
}

function alignLyric(animate: boolean) {
    const panel = lyricsEl.value
    const line = panel?.querySelector<HTMLElement>('.current-lyric')
    if (!panel?.clientHeight) return
    panel.scrollTo({
        top: line ? line.offsetTop - Math.min(200, panel.clientHeight * .4) : 0,
        behavior: animate && !reduceMotion.value ? 'smooth' : 'instant'
    })
}

watch([active, lyrics], () => alignLyric(true), { flush: 'post' })
watch(lyricsEl, (panel, _, cleanup) => {
    if (!panel) return
    const observer = new ResizeObserver(() => alignLyric(false))
    observer.observe(panel)
    cleanup(() => observer.disconnect())
}, { flush: 'post' })

watch([() => session.profile?.userid, () => player.song?.id], ([user, id]) => {
    if (user && id && !localKey.value && likes.state === 'idle') likes.load()
})
watch(error, message => { if (message) ElMessage.warning(message) })
watch(() => player.revision, () => {
    audioEl.value?.pause()
    current.value = 0
    duration.value = 0
    playing.value = false
    if (!player.song) fullscreen.value = false
})
watch(url, value => { if (value) play() }, { flush: 'post' })

function toTime(seconds: number) {
    return [Math.floor(seconds / 60), Math.floor(seconds % 60)].map(n => String(n).padStart(2, '0')).join(':')
}

function getCurr() {
    if (audioEl.value && url.value) current.value = audioEl.value.currentTime
}

function showLong() {
    const length = audioEl.value?.duration
    duration.value = length && Number.isFinite(length) ? length : 0
}

function seek(seconds: number) {
    if (audioEl.value && url.value) {
        audioEl.value.currentTime = seconds
        current.value = seconds
    }
}

function seekAndPlay(seconds: number) {
    seek(seconds)
    play()
}

function audioError() {
    if (url.value) {
        playing.value = false
        ElMessage.warning(localKey.value ? '无法播放，请检查本地文件是否可读或浏览器是否支持该音频格式' : '无法播放此音频，请重试')
    }
}

async function play() {
    if (!url.value) {
        if (error.value) player.select(player.position)
        else if (!player.song) player.select(0)
        return
    }
    const revision = player.revision
    try {
        await audioEl.value?.play()
    } catch (reason) {
        if (player.revision === revision && reason instanceof Error && reason.name === 'NotAllowedError') {
            ElMessage.info('请点击播放按钮开始播放')
        }
    }
}

function pause() {
    audioEl.value?.pause()
}

function plays() {
    if (audioEl.value?.paused) play()
    else pause()
}

function ended() {
    if (mode.value === 1) seekAndPlay(0)
    else next()
}

function next() {
    player.advance(1, mode.value === 2)
}

function prev() {
    player.advance(-1, mode.value === 2)
}

const actions = { play, pause, previoustrack: prev, nexttrack: next }
function setMediaActions(enabled: boolean) {
    if (!navigator.mediaSession) return
    for (const [action, handler] of Object.entries(actions)) {
        try {
            navigator.mediaSession.setActionHandler(action as MediaSessionAction, enabled ? handler : null)
        } catch {
            // Some browsers support only a subset of Media Session actions.
        }
    }
}

setMediaActions(true)
watch([() => player.song, album], ([song, info]) => {
    if (!navigator.mediaSession || typeof MediaMetadata === 'undefined') return
    navigator.mediaSession.metadata = song ? new MediaMetadata({
        title: song.title,
        artist: song.artists.map(a => a.name).join(', '),
        album: info?.name,
        artwork: info?.cover ? [{ src: info.cover }] : []
    }) : null
}, { immediate: true })

onBeforeUnmount(() => {
    pause()
    setMediaActions(false)
    if (navigator.mediaSession) navigator.mediaSession.metadata = null
    player.clear()
})
</script>

<style scoped>
#player {
  position: fixed;
  z-index: 2000;
  bottom: var(--player-bottom);
  left: calc(50% + (var(--sidebar-width) + var(--shell-gap)) / 2);
  transform: translateX(-50%);
  width: min(970px, calc(100% - var(--sidebar-width) - 4 * var(--shell-gap)));
  height: var(--player-height);
  box-sizing: border-box;
  display: grid;
  grid-template-columns: minmax(0,1fr) minmax(270px,44%) minmax(0,1fr);
  align-items: center;
  gap: 20px;
  padding: 0 22px 0 13px;
  color: white;
  background: var(--player-glass);
  border-radius: 24px;
  border: 1px solid #ffffff29;
  box-shadow: inset 0 1px #ffffff0d, 0 14px 42px #0005, 0 2px 8px #0002;
  backdrop-filter: var(--glass-filter);
  -webkit-backdrop-filter: var(--glass-filter);
}
.now, .details, .extras { display: flex; align-items: center; min-width: 0; }
.now { gap: 12px; }
.cover {
  position: relative;
  flex: none;
  display: grid;
  place-items: center;
  color: #ffffffa6;
  background: linear-gradient(135deg, #ffffff1e, #ffffff07);
  box-shadow: inset 0 0 0 1px #ffffff0d;
  overflow: hidden;
  aspect-ratio: 1;
}
#album-cover {
  padding: 0;
  border: 0;
  width: 58px;
  border-radius: 14px;
}
.cover img { width: 100%; height: 100%; object-fit: cover; position: absolute; inset: 0; }
#album-cover:enabled, .action:enabled { cursor: pointer; }
#album-cover span {
  position: absolute;
  inset: 0;
  background: #0006;
  color: white;
  display: grid;
  place-items: center;
  opacity: 0;
  transition: opacity .18s;
}
#album-cover:enabled:is(:hover, :focus-visible) span { opacity: 1; }
.info { min-width: 0; text-align: left; }
.title { font-size: 15px; font-weight: 650; letter-spacing: .01em; }
.byline { margin-top: 4px; color: #ffffffa8; font-size: 12px; }
.byline a { color: inherit; text-decoration: none; }
.byline a:hover { text-decoration: underline; color: white; }
.local-badge {
  display: inline-block;
  font-size: 10px;
  line-height: 1.4;
  padding: 0 4px;
  border: 1px solid #ffffff42;
  border-radius: 4px;
  margin-right: 6px;
  vertical-align: 1px;
}
.action, .now .heart, .details .heart {
  display: grid;
  flex: none;
  place-items: center;
  width: 36px;
  height: 36px;
  border: 0;
  padding: 0;
  background: transparent;
  color: #ffffffc9;
  border-radius: 50%;
  transition: background .15s;
}
.heart[aria-pressed=true] { color: #ff8994; }
.heart { cursor: pointer; }
.action:disabled { opacity: .46; }
.action:enabled:hover, .heart:hover { background: #ffffff18; }
.extras { justify-content: flex-end; }
.extras input { width: min(84px, 40%); height: 5px; cursor: pointer; accent-color: white; }
.transport { min-width: 0; padding-top: 5px; }
.timeline { display: flex; align-items: center; gap: 10px; margin-top: 2px; }
time { color: #ffffffba; font-size: 11px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.full-now { display: flex; flex-direction: column; }
.full-art {
  width: min(100%, max(110px, calc(100dvh - 328px)));
  align-self: center;
  border-radius: 5%;
  box-shadow: 0 24px 60px #0004, 0 2px 10px #0002;
}
.details { margin: clamp(16px, 3vh, 36px) 0 0; gap: 6px; }
.details .info { flex: 1; }
h1 { margin: 0; font-size: clamp(22px, 2vw, 36px); font-weight: 700; line-height: 1.25; letter-spacing: -.025em; }
.details .byline { font-size: clamp(14px, 1.1vw, 18px); margin-top: 6px; }
.details .action, .details .heart { width: 40px; height: 40px; background: #ffffff0e; }
.details .action:hover, .details .heart:hover { background: #ffffff20; }
.details .heart :deep(svg) { width: 21px; height: 21px; }
.full-timeline {
  margin: clamp(12px, 2.2vh, 26px) 0 clamp(10px, 1.6vh, 22px);
  display: grid;
  grid-template-columns: 1fr auto;
  --track-height: 9px;
}
.full-timeline input { grid-column: 1/-1; }
.full-timeline time { font-size: 12px; }
#lyrics {
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  position: relative;
  overflow: auto;
  scrollbar-width: none;
}
#lyrics::-webkit-scrollbar { display: none; }
.plain-lyrics, .lyric { white-space: pre-line; }
.lyric {
  display: block;
  width: fit-content;
  max-width: 100%;
  padding: 10px;
  border: 0;
  border-radius: 5px;
  background: none;
  text-align: left;
  color: white;
  font-weight: 200;
  font-size: 40px;
  margin-bottom: 25px;
  filter: blur(3px);
  transform: scale(.8) translate(-10%, 0);
  transition: filter .3s, transform .3s, font-weight .3s, background-color .3s;
  cursor: pointer;
}
.lyric:hover { background-color: #ffffff19; }
.current-lyric, .lyric:focus-visible {
  filter: none;
  transform: scale(1);
  font-weight: 700;
}
.translation { display: block; margin-top: 5px; font-size: 30px; }
@media (max-width: 700px), (max-height: 560px) {
  .lyric { font-size: 24px; margin-bottom: 8px; }
  .translation { font-size: 18px; }
}
@media (max-width: 1000px) {
  #player { padding-inline: 10px; gap: 12px; }
  .now .heart, .extras input { display: none; }
  #album-cover { width: 50px; }
}
@media (max-width: 700px) {
  #player {
    width: calc(100% - var(--sidebar-width) - 3 * var(--shell-gap));
    grid-template-columns: minmax(0,1fr) auto;
    border-radius: 19px;
    gap: 4px;
    padding: 4px 6px 0 10px;
  }
  .now { gap: 9px; }
  #album-cover { width: 44px; border-radius: 11px; }
  .title { font-size: 14px; }
  .byline { margin-top: 2px; }
  .transport { padding: 0; }
  .timeline { position: absolute; left: 18px; right: 18px; top: -10px; margin: 0; }
  .extras, .timeline time { display: none; }
}
@media (max-width: 620px) {
  #player { left: 50%; width: calc(100% - 2 * var(--shell-gap)); }
}
.full-now.compact .details { min-height: 54px; margin-top: 0; }
.thumbnail { width: 52px; height: 52px; border-radius: 10px; object-fit: cover; margin-right: 6px; }
.full-now.compact .full-timeline { margin: 10px 0; }
@media (max-height: 560px) and (orientation: landscape) {
  .full-now.compact {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(220px, 42%);
    column-gap: 16px;
    align-items: center;
  }
  .full-now.compact .full-timeline { grid-column: 1 / -1; grid-row: 1; margin: 0; }
  .thumbnail { width: 40px; height: 40px; }
  .full-now.compact .details { min-height: 44px; }
  .full-art { width: min(26dvh, 34vw); }
  .details { margin-top: 8px; }
  .full-timeline { margin: 4px 0; }
  .details .action, .details .heart { width: 32px; height: 32px; }
  h1 { font-size: 18px; }
  .details .byline { font-size: 12px; }
}
</style>
