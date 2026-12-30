<template>
  <div class="tracks" :class="{ wall }" :style="{ '--columns': layout }">
    <div v-if="!wall" class="columns labels" aria-hidden="true">
      <span></span><span>歌曲</span><span v-for="key in columns" :key="key">{{ columnLabels[key] }}</span><span></span>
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
          <small v-if="!wall && columns.length" class="compact hide_text">{{ compactText(track) }}</small>
        </span>
      </button>
      <template v-if="!wall">
        <template v-for="key in columns" :key="key">
          <button v-if="key === 'album'" class="album field hide_text" :title="albumName(track)" @click="emit('album', track)">{{ albumName(track) }}</button>
          <span v-else class="field hide_text" :title="cell(track, key)">{{ cell(track, key) }}</span>
        </template>
      </template>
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
import { computed, ref } from 'vue'
import { AudioLines, Disc3, Ellipsis, Heart, ImagePlus, ListEnd, ListMusic, ListPlus, LockKeyhole, Minus, Play, UserRound, Wrench } from '@lucide/vue'
import { ElMessage } from 'element-plus'
import { useLocalLibrary } from '@/stores/local'
import { usePlayerStore } from '@/stores/player'
import { albumName, artistName, duration, sizeText, columnText, columnLabels, type Column } from './catalog'
import LocalArt from './LocalArt.vue'
import type { LocalTrack } from './types'
import { canEditCover } from './tool-scope'

const props = defineProps<{
  tracks: LocalTrack[]; offset: number; selecting: boolean; selected: Set<string>
  list: boolean; wall: boolean; columns: Column[]
}>()
const widths: Partial<Record<Column, string>> = {
  album: 'minmax(102px,1fr)', path: 'minmax(180px,1.2fr)', genre: 'minmax(88px,.8fr)',
  bitrate: '85px', sampleRate: '80px', size: '75px', track: '40px', year: '46px',
}
const layout = computed(() => ['26px', 'minmax(150px,1.45fr)', ...props.columns.map(key => widths[key] ?? '62px'), '110px'].join(' '))
function cell(track: LocalTrack, key: Column) {
  return columnText(track, key, key === 'count' ? library.history[track.key]?.count : 0)
}
function compactText(track: LocalTrack) {
  return props.columns.map(key => cell(track, key)).join(' · ')
}
const emit = defineEmits<{
  play: [track: LocalTrack]; album: [track: LocalTrack]; artist: [track: LocalTrack]; toggle: [key: string]
  enqueue: [tracks: LocalTrack[]]; addList: [tracks: LocalTrack[]]; removeList: [tracks: LocalTrack[]]
  cover: [track: LocalTrack]; organize: [track: LocalTrack]
}>()
const player = usePlayerStore()
const library = useLocalLibrary()
// A tool can finish refreshing the index after the dialog has opened.
// Keep just the identity so its cover, lyrics and tags follow the new row.
const detailKey = ref('')
const detail = computed<LocalTrack | undefined>({
  get: () => library.byKey.get(detailKey.value),
  set: track => { detailKey.value = track?.key ?? '' },
})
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
.tracks { overflow-x: auto; }
.columns {
  display: grid; grid-template-columns: var(--columns);
  column-gap: 14px; align-items: center; padding: 9px 12px; color: var(--text-color-secondary); font-size: 14px;
}
.labels { color: var(--text-color-tertiary); font-size: 12px; border-bottom: 1px solid var(--bd-color); padding-block: 12px; }
.track { border-radius: 12px; }
.track:hover, .track.selected { background: var(--surface-hover); }
.track.active { background: var(--accent-subtle); }
.number, .field { font-size: 13px; font-variant-numeric: tabular-nums; color: var(--text-color-tertiary); }
.number { display: grid; place-items: center; }
.compact { display: none; }
.field { min-width: 0; color: var(--text-color-secondary); }
.song, .details { display: flex; align-items: center; gap: 12px; text-align: left; min-width: 0; }
.tracks .album { min-width: 0; text-align: left; }
button.album:hover { text-decoration: underline; }
.tile { position: relative; width: 46px; height: 46px; overflow: hidden; flex-shrink: 0; border-radius: 9px; }
.tile .hover { display: none; }
.song:hover .hover { display: block; position: absolute; inset: 0; margin: auto; color: white; box-shadow: 0 0 0 150px #0006; background: #0006; }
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
.wall {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(148px, 1fr));
  margin-top: 14px; gap: 14px;
}
.wall .track { display: flex; flex-direction: column; align-items: stretch; padding: 7px; position: relative; min-width: 0; }
.wall .tile { width: 100%; height: auto; aspect-ratio: 1; border-radius: 12px; }
.wall .song { flex-direction: column; gap: 10px; align-items: stretch; }
.wall .number, .wall input { position: absolute; top: 14px; left: 14px; z-index: 1; }
.wall .number { padding: 4px 7px; border-radius: 9px; font-size: 11px; background: #111a; color: #fff; pointer-events: none; }
.wall .actions { justify-content: space-between; }
@media (max-width: 980px) {
  .columns { gap: 8px; padding-inline: 6px; }
}
@media (max-width: 730px) {
  .columns { grid-template-columns: auto minmax(0, 1fr) 80px; gap: 4px; padding-inline: 0; }
  .tracks:not(.wall) .next, .columns .field, .labels, .number { display: none; }
  .actions .square { width: 39px; height: 42px; }
  .song { grid-column: 2; gap: 9px; }
  .compact { display: block; font-size: 11px; color: var(--text-color-tertiary); }
  .tracks { margin-top: 9px; }
  .wall { grid-template-columns: repeat(auto-fill, minmax(125px, 1fr)); gap: 9px; }
  .wall .track { padding: 5px; }
  .track { padding-block: 7px; }
  .tile { width: 42px; height: 42px; }
  strong { font-size: 14px; }
}
</style>
