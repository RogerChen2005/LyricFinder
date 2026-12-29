<template>
  <div class="tracks">
    <div class="columns labels" aria-hidden="true">
      <span></span><span>歌曲</span><span class="album">专辑</span><span class="format">格式</span>
      <span class="time">时长</span><span></span>
    </div>
    <div v-for="(track, i) in tracks" :key="track.key" class="columns track" data-testid="local-track"
      :class="{ active: player.song?.localKey === track.key, selected: selected.has(track.key), locked: library.locked.has(track.rootId) }">
      <input v-if="selecting" type="checkbox" :checked="selected.has(track.key)" :aria-label="'选择 ' + track.title"
        @change="emit('toggle', track.key)" />
      <span v-else class="number">
        <AudioLines v-if="player.song?.localKey === track.key" :size="17" />
        <LockKeyhole v-else-if="library.locked.has(track.rootId)" :size="15" />
        <template v-else>{{ offset + i + 1 }}</template>
      </span>
      <button class="song" :aria-label="(selecting ? '勾选 ' : '播放 ') + track.title" :title="track.title"
        @click="selecting ? emit('toggle', track.key) : emit('play', track)">
        <span class="tile"><LocalArt :track-key="track.key" /><Play class="hover" :size="17" fill="currentColor" /></span>
        <span class="metadata">
          <strong class="hide_text">{{ track.title }}</strong>
          <small class="hide_text">{{ artistName(track) }}<template v-if="track.hasLyrics"><span class="tag">词</span></template></small>
        </span>
      </button>
      <button class="album hide_text" :title="albumName(track)" @click="emit('album', track)">{{ albumName(track) }}</button>
      <span class="format">{{ track.format }}</span>
      <span class="time">{{ duration(track.duration) }}</span>
      <div class="actions">
        <button class="square" :title="library.isFavorite(track.key) ? '取消收藏' : '收藏'"
          :aria-label="(library.isFavorite(track.key) ? '取消收藏 ' : '收藏 ') + track.title"
          :aria-pressed="library.isFavorite(track.key)" @click="library.toggleFavorite(track.key)">
          <Heart :fill="library.isFavorite(track.key) ? 'currentColor' : 'none'" />
        </button>
        <button class="square next" title="下一首播放" :aria-label="'下一首播放 ' + track.title" @click="next(track)"><ListPlus /></button>
        <button class="square" title="歌曲信息和更多操作" :aria-label="'更多操作 ' + track.title" @click="detail = track"><Ellipsis /></button>
      </div>
    </div>
    <el-dialog v-if="detail" :model-value="true" title="歌曲信息" width="min(470px, 94vw)" class="local-dialog" append-to-body
      @close="detail = undefined">
      <div class="details">
        <span class="tile"><LocalArt :track-key="detail.key" /></span>
        <div><h3>{{ detail.title }}</h3><p>{{ artistName(detail) }} · {{ albumName(detail) }}</p></div>
      </div>
      <dl>
        <dt>文件</dt><dd>{{ library.byId.get(detail.rootId)?.name }}/{{ detail.path }}</dd>
        <dt>音频</dt><dd>{{ technical(detail) }}</dd>
        <template v-if="detail.year || detail.genre || detail.track">
          <dt>标签</dt><dd>{{ [detail.year, detail.genre, detail.track && '曲目 ' + detail.track].filter(Boolean).join(' · ') }}</dd>
        </template>
        <dt>歌词</dt><dd>{{ detail.lyricPath?.split('/').pop() || (detail.embeddedLyrics ? '内嵌歌词' : '无本地歌词') }}</dd>
        <dt>封面</dt><dd>{{ detail.embeddedCover ? '内嵌封面' : (detail.coverPath?.split('/').pop() || '无本地封面') }}</dd>
        <dt>播放</dt><dd>{{ library.history[detail.key]?.count || 0 }} 次</dd>
      </dl>
      <div class="menu">
        <button class="pill" @click="emit('artist', detail); detail = undefined"><UserRound />查看歌手</button>
        <button class="pill" @click="emit('album', detail); detail = undefined"><Disc3 />查看专辑</button>
        <button class="pill" @click="next(detail); detail = undefined"><ListPlus />下一首播放</button>
        <button class="pill" @click="emit('enqueue', [detail]); detail = undefined"><ListEnd />加入队尾</button>
        <button class="pill" @click="emit('addList', [detail]); detail = undefined"><ListMusic />加入本地歌单</button>
        <button class="pill" :disabled="library.scanning || !canEditCover(detail)" :title="canEditCover(detail) ? '编辑封面' : '此格式暂不支持写入封面'"
          @click="emit('cover', detail); detail = undefined"><ImagePlus />编辑封面</button>
        <button class="pill" :disabled="library.scanning" @click="emit('organize', detail); detail = undefined"><Wrench />整理这首歌</button>
        <button v-if="list" class="pill problem" @click="emit('removeList', [detail]); detail = undefined"><Minus />移出此歌单</button>
      </div>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { shallowRef } from 'vue'
import { AudioLines, Disc3, Ellipsis, Heart, ImagePlus, ListEnd, ListMusic, ListPlus, LockKeyhole, Minus, Play, UserRound, Wrench } from '@lucide/vue'
import { ElMessage } from 'element-plus'
import { useLocalLibrary } from '@/stores/local'
import { usePlayerStore } from '@/stores/player'
import { albumName, artistName, duration, sizeText } from './catalog'
import LocalArt from './LocalArt.vue'
import type { LocalTrack } from './types'
import { canEditCover } from './tool-scope'

defineProps<{ tracks: LocalTrack[]; offset: number; selecting: boolean; selected: Set<string>; list: boolean }>()
const emit = defineEmits<{
  play: [track: LocalTrack]; album: [track: LocalTrack]; artist: [track: LocalTrack]; toggle: [key: string]
  enqueue: [tracks: LocalTrack[]]; addList: [tracks: LocalTrack[]]; removeList: [tracks: LocalTrack[]]
  cover: [track: LocalTrack]; organize: [track: LocalTrack]
}>()
const player = usePlayerStore()
const library = useLocalLibrary()
const detail = shallowRef<LocalTrack>()
function next(track: LocalTrack) {
  if (player.song?.localKey === track.key) return ElMessage.info('当前正在播放这首歌')
  player.next(library.asSong(track))
  ElMessage.success('已设为下一首')
}
function technical(track: LocalTrack) {
  return [track.format, duration(track.duration), sizeText(track.size),
    track.sampleRate && track.sampleRate / 1000 + ' kHz', track.bitsPerSample && track.bitsPerSample + ' bit',
    track.bitrate && Math.round(track.bitrate / 1000) + ' kbps'].filter(Boolean).join(' · ')
}
</script>

<style scoped>
.columns {
  display: grid; grid-template-columns: 30px minmax(0, 1.45fr) minmax(0, 1fr) 66px 54px 114px;
  column-gap: 14px; align-items: center; padding: 9px 12px; color: var(--text-color-secondary); font-size: 14px;
}
.labels { color: var(--text-color-tertiary); font-size: 12px; border-bottom: 1px solid var(--bd-color); padding-block: 12px; }
.track { border-radius: 12px; }
.track:hover, .track.selected { background: var(--surface-hover); }
.track.active { background: var(--accent-subtle); }
.number, .time { font-size: 13px; font-variant-numeric: tabular-nums; color: var(--text-color-tertiary); }
.number { display: grid; place-items: center; }
.time { text-align: right; }
.format { font-size: 12px; color: var(--text-color-tertiary); }
.song, .details { display: flex; align-items: center; gap: 12px; text-align: left; min-width: 0; }
.tracks .album { min-width: 0; text-align: left; }
button.album:hover { text-decoration: underline; }
.tile { position: relative; width: 46px; height: 46px; overflow: hidden; flex-shrink: 0; border-radius: 9px; }
.tile .hover { display: none; }
.song:hover .hover { display: block; position: absolute; inset: 0; margin: auto; color: white; box-shadow: 0 0 0 40px #0006; background: #0006; }
.metadata { min-width: 0; display: grid; gap: 4px; }
strong { font-size: 15px; font-weight: 570; color: var(--text-color); }
.active strong, .active .number { color: var(--accent); }
.locked strong { color: var(--text-color-tertiary); }
.tag { display: inline-block; font-size: 10px; border: 1px solid var(--bd-color-strong); padding: 0 3px; border-radius: 4px; margin-left: 7px; }
.actions { display: flex; justify-content: flex-end; }
.actions .square { width: 36px; height: 38px; }
.actions button[aria-pressed=true] { color: var(--danger); }
.actions .square[aria-pressed=true]:hover:not(:disabled) { color: var(--danger); }
.actions svg { width: 18px; height: 18px; }
input[type=checkbox] { width: 18px; height: 18px; justify-self: center; cursor: pointer; }
.details { overflow-wrap: anywhere; }
.details h3 { font-size: 17px; margin-bottom: 7px; }
.details .tile { width: 66px; height: 66px; }
dl { display: grid; grid-template-columns: auto 1fr; gap: 8px 15px; font-size: 13px; line-height: 1.6; margin: 22px 0; }
dt { color: var(--text-color-secondary); }
dd { margin: 0; overflow-wrap: anywhere; }
.menu { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.menu .pill { padding-inline: 4px; font-size: 13px; }
@media (max-width: 980px) {
  .columns { grid-template-columns: 26px minmax(0, 1.5fr) minmax(0, 1fr) 48px 110px; gap: 8px; padding-inline: 6px; }
  .format { display: none; }
}
@media (max-width: 700px) {
  .columns { grid-template-columns: auto minmax(0, 1fr) 42px 80px; gap: 4px; padding-inline: 0; }
  .columns .next, .album, .labels, .number { display: none; }
  .actions .square { width: 39px; height: 42px; }
  .song { grid-column: 2; gap: 9px; }
  .time { font-size: 11px; }
  .tracks { margin-top: 9px; }
  .track { padding-block: 7px; }
  .tile { width: 42px; height: 42px; }
  strong { font-size: 14px; }
}
</style>
