<template>
    <img v-if="album?.cover" class="art-tint" :class="{ playing: isPlaying === 'pause' }" :src="album.cover" alt="" />
    <CDrawer v-model:visible="list_show">
        <template #content>
            <div id="drawer" class="drawer-body" tabindex="-1">
                <div style="height: 80px;">
                    <h2>播放列表</h2>
                </div>
                <template v-if="compact">
                    <el-empty v-if="!player.playlist.length" description="播放列表为空" />
                    <div class="queue-row" v-for="(row, index) in player.playlist" :key="index">
                        <button :aria-label="'播放 ' + row.title" :aria-current="player.position === index"
                            class="queue-item" @click="player.select(index)">
                            <strong class="hide_text">{{ row.title }}</strong>
                            <span class="hide_text">{{ row.artists.map(a => a.name).join(' / ') }}</span>
                        </button>
                        <button class="queue-remove" :aria-label="'移除 ' + row.title" @click="player.remove(index)">
                            <box-icon name="x" />
                        </button>
                    </div>
                </template>
                <el-table v-else :data="player.playlist" style="width: 100%;">
                    <el-table-column fixed="left" label="" width="30">
                        <template #default="header">
                            <box-icon name='volume-full' v-if="player.position === header.$index"
                                color='var(--text-color)' size="xs"></box-icon>
                        </template>
                    </el-table-column>
                    <el-table-column type="index" />
                    <el-table-column prop="title" label="名称" />
                    <el-table-column prop="artists" label="歌手">
                        <template #default="scope">
                            <div v-for="i in scope.row.artists" :key="i.id">
                                <el-link @click="display_artist(i)">{{ i.name }}</el-link>
                            </div>
                        </template>
                    </el-table-column>
                    <el-table-column prop="album" label="专辑">
                        <template #default="scope">
                            <el-link @click="display_album(scope.row.album)">{{ scope.row.album.name }}</el-link>
                        </template>
                    </el-table-column>
                    <el-table-column fixed="right" label="操作">
                        <template #default="scope">
                            <div style="display: flex;flex-direction: row;">
                                <el-button link type="danger" size="small" @click="player.remove(scope.$index)">移除</el-button>
                            </div>
                            <div style="display: flex;flex-direction: row;">
                                <el-button link type="primary" size="small" @click="player.select(scope.$index)">播放</el-button>
                            </div>
                        </template>
                    </el-table-column>
                </el-table>
            </div>
        </template>
    </CDrawer>
    <CPage ref="fullscreenEl" v-model:visible="full_screened" :bg="album?.cover ? `url(${album.cover})` : undefined">
        <template #left>
            <img v-if="album?.cover" alt="" id="full-cover" :src="album.cover">
            <div class="full-title" style="text-align: left">
                <div id="full-title">{{ player.song?.title ?? '未播放歌曲' }}</div>
                <div id="full-artist"
                    @click="() => { fullscreenEl?.handleClose(); firstArtist && display_artist(firstArtist) }">
                    {{ firstArtist?.name }}
                </div>
            </div>
            <div class="full-slider colbox">
                <div style="margin-right: 8px;">{{ toTime(current) }}</div>
                <CProgressBar v-model="current" :max="duration" @update:model-value="changeLong" style="flex: 1; margin: 0 5px;" />
                <div style="margin-left: 8px;">{{ toTime(duration) }}</div>
            </div>
            <div class="full-controllers">
                <box-icon name='skip-previous' @click="prev" color='var(--text-color-light)' size='80px'></box-icon>
                <box-icon :name='isPlaying' @click="plays" color='var(--text-color-light)' size='80px'></box-icon>
                <box-icon name='skip-next' @click="next" color='var(--text-color-light)' size='80px'></box-icon>
            </div>
            <div class="full-settings">
                <div style="cursor: pointer;" class="colbox">
                    <box-icon v-if="mode < 2" name='repeat' type='solid' @click="change_mode"
                        color='var(--text-color-light)'></box-icon>
                    <box-icon v-if="mode === 2" name='shuffle' type='solid' @click="change_mode"
                        color='var(--text-color-light)'></box-icon>
                    <div v-if="mode === 1">1</div>
                </div>
                <box-icon name='playlist' type='solid' @click="list_show = true;"
                    style="margin-right: 10px;cursor: pointer;" color='var(--text-color-light)'></box-icon>
            </div>
        </template>
        <template #right>
            <div id="lyrics" ref="lyricsEl">
                <div v-if="lyricStatus">{{ lyricStatus }}</div>
                <div v-else-if="!lyrics.lines.length" class="plain-lyrics">{{ lyrics.untimed.join('\n') }}</div>
                <div v-for="(line, index) in lyrics.lines" :key="line.timeMs" class="lyric"
                    :class="{ 'current-lyric': index === active }" @click="seekAndPlay(line.timeMs / 1000)">
                    <div>{{ line.original.join('\n') }}</div>
                    <div v-if="line.translation.length" class="full-translate-lyric">{{ line.translation.join('\n') }}</div>
                </div>
            </div>
        </template>
    </CPage>
    <div id="player" class="glass" :class="{ visible }">
        <div id="slider">
            <CProgressBar v-model="current" :max="duration" @update:model-value="changeLong"
                style="--bar-played: var(--accent); --bar-track: var(--bd-color-strong); --bar-thumb: var(--accent);" />
        </div>
        <audio ref="audioEl" :src="url || undefined" @loadedmetadata="showLong" @timeupdate="getCurr"
            @play="isPlaying = 'pause'" @pause="isPlaying = 'play'" @ended="ended" @error="audioError"></audio>
        <div id="player-ui">
            <div id="left">
                <button id="album-cover" aria-label="打开歌词" :disabled="!player.song" @click="full_screened = true">
                    <img v-if="album?.cover" :src="album.cover" alt="" />
                    <box-icon v-else name="music" />
                </button>
                <div style="text-align: left;width: 100%;overflow: hidden;">
                    <p class="hide_text" id="title">{{ player.song?.title ?? '未播放歌曲' }}</p>
                    <div class="hide_text" id="artist">
                        <el-link v-if="firstArtist" @click="display_artist(firstArtist)">{{ firstArtist.name }}</el-link>
                    </div>
                </div>
            </div>
            <div id="mid">
                <box-icon name='skip-previous' @click="prev" color='var(--text-color)' size='md'></box-icon>
                <box-icon :name='isPlaying' @click="plays" color='var(--text-color)' size='lg'></box-icon>
                <box-icon name='skip-next' @click="next" color='var(--text-color)' size='md'></box-icon>
            </div>
            <div class="player-extras">
                <div class="time">
                    <div style="">{{ toTime(current) }}</div>/
                    <div style="">{{ toTime(duration) }}</div>
                </div>
                <box-icon name='download' type='solid' color='var(--text-color)' @click="player.song && store.queue?.add(player.song)"
                    style="margin-right: 10px;cursor: pointer;"></box-icon>
                <div style="margin-right:10px;cursor: pointer;" class="colbox">
                    <box-icon v-if="mode < 2" name='repeat' type='solid' color='var(--text-color)'
                        @click="change_mode"></box-icon>
                    <box-icon v-if="mode === 2" name='shuffle' type='solid' color='var(--text-color)'
                        @click="change_mode"></box-icon>
                    <div v-if="mode === 1">1</div>
                </div>
                <box-icon name='playlist' type='solid' color='var(--text-color)' @click="list_show = true;"
                    style="margin-right: 10px;cursor: pointer;"></box-icon>
                <box-icon @click="visible = false" color='var(--text-color)' style="margin-right: 10px;cursor: pointer;"
                    name='collapse-alt'></box-icon>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { useAppStore } from '@/stores'
import { usePlayerStore } from '@/stores/player'
import { useMediaQuery } from '@/composables/useMediaQuery'
import { usePlayback } from '@/composables/usePlayback'
import { activeLine } from '@/utils/lrc'
import CDrawer from './UI/CDrawer.vue'
import CPage from './UI/CPage.vue'
import CProgressBar from './UI/CProgressBar.vue'

const compact = useMediaQuery('(max-width: 620px)')
const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
const router = useRouter()
const store = useAppStore()
const player = usePlayerStore()
const fullscreenEl = ref<InstanceType<typeof CPage>>()
const lyricsEl = ref<HTMLElement>()
const audioEl = ref<HTMLAudioElement>()
const current = ref(0)
const duration = ref(0)
const isPlaying = ref<'play' | 'pause'>('play')
const visible = defineModel<boolean>('visible', { required: true })
const list_show = ref(false)
const mode = ref(0)
const modes = ['列表循环', '单曲循环', '随机播放']
const full_screened = ref(false)
const firstArtist = computed(() => player.song?.artists[0])
const { url, album, error, lyrics, lyricStatus } = usePlayback(full_screened, () => store.settings.quality || 'exhigh')
const active = computed(() => activeLine(lyrics.value.lines, current.value * 1000))

watch(active, index => {
    const line = lyricsEl.value?.children[index] as HTMLElement | undefined
    lyricsEl.value?.scrollTo({ top: line ? line.offsetTop - 200 : 0, behavior: reduceMotion.value ? 'instant' : 'smooth' })
}, { flush: 'post' })

watch(error, message => { if (message) ElMessage.warning(message) })
watch(() => player.revision, () => {
    audioEl.value?.pause()
    current.value = 0
    duration.value = 0
    isPlaying.value = 'play'
    if (!player.song) full_screened.value = false
    else visible.value = true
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

function changeLong(seconds: number) {
    if (audioEl.value && url.value) {
        audioEl.value.currentTime = seconds
        current.value = seconds
    }
}

function seekAndPlay(seconds: number) {
    changeLong(seconds)
    play()
}

function audioError() {
    if (url.value) {
        isPlaying.value = 'play'
        ElMessage.warning('无法播放此音频，请重试')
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

function change_mode() {
    mode.value = (mode.value + 1) % modes.length
    ElMessage.info(modes[mode.value])
}

function display_album(item: { id: number }) {
    list_show.value = false
    router.push({ path: '/album', query: { id: item.id } })
}

function display_artist(item: { id: number }) {
    list_show.value = false
    router.push({ path: '/artist', query: { id: item.id } })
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
.full-controllers {
    display: flex;
    justify-content: space-between;
}

#full-cover {
    margin: 5px;
    border-radius: 10px;
    width: calc(100% - 10px);
}

#full-title {
    font-size: 35px;
    font-weight: 700;
}

#full-artist {
    font-size: 20px;
    font-weight: 400;
    cursor: pointer;
}

#full-artist:hover {
    text-decoration: underline;
}

.full-settings {
    display: flex;
    justify-content: space-around;
}

.full-slider {
    display: flex;
    flex-direction: row;
    justify-content: space-between;
    align-items: center;
    color: #d0d0d0;
    transform: translate(0, 10px);
}

#lyrics {
    width: 100%;
    height: 100%;
    overflow: auto;
}

#lyrics::-webkit-scrollbar {
    display: none;
}

.plain-lyrics, .lyric {
    white-space: pre-line;
}

.lyric {
    width: fit-content;
    border-radius: 5px;
    font-weight: 200;
    font-size: 40px;
    margin-bottom: 25px;
    filter: blur(3px);
    transition: .3s;
    transform: scale(0.8) translate(-10%, 0);
    padding: 10px;
    cursor: default;
}

.lyric:hover {
    background-color: #ffffff19;
}

.current-lyric {
    filter: none;
    transform: scale(1);
    font-weight: 700;
}

.full-translate-lyric{
    font-size: 30px;
    margin-top: 5px;
}

/* The art extends behind navigation and transport controls, without recoloring text. */
.art-tint {
    position: fixed;
    z-index: -1;
    inset: -12%;
    width: 124%;
    height: 124%;
    pointer-events: none;
    object-fit: cover;
    filter: blur(75px) saturate(150%);
    opacity: 0;
    transition: opacity .7s ease;
}
.art-tint.playing { opacity: var(--art-opacity); }
#player {
    position: fixed;
    width: min(840px, calc(100% - var(--sidebar-width) - 4 * var(--shell-gap)));
    height: 78px;
    border-radius: 25px;
    background-color: var(--glass-thick);
    box-shadow: inset 0 1px var(--glass-shine), var(--shadow-float);
    bottom: calc(var(--shell-gap) + 10px);
    left: calc(50% + (var(--sidebar-width) + var(--shell-gap)) / 2);
    transform: translate(-50%, 180%);
    transition: transform .38s cubic-bezier(.16,1,.3,1), visibility .38s;
    z-index: 2000;
    visibility: hidden;
}
#player.visible { visibility: visible; transform: translate(-50%, 0); }
#player-ui {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    height: 100%;
    align-items: center;
    padding: 0 12px;
}
#left, #mid, .player-extras, .time { display: flex; align-items: center; }
#left { min-width: 0; gap: 12px; }
#album-cover {
    background: var(--accent-subtle);
    color: var(--accent);
    width: 54px;
    height: 54px;
    border-radius: 14px;
    padding: 0;
    flex: none;
    border: 0;
    cursor: pointer;
    overflow: hidden;
    transition: transform .18s;
}
#album-cover img { width: 100%; height: 100%; object-fit: cover; }
#album-cover:hover { transform: scale(1.04); }
#player-ui #title { font-size: 15px; font-weight: 600; margin: 0 0 3px; }
#player-ui #artist { font-size: 12px; color: var(--text-color-secondary); }
#mid { gap: 5px; }
#mid > * { cursor: pointer; }
.player-extras { justify-content: flex-end; }
.time { font-size: 12px; font-variant-numeric: tabular-nums; gap: 4px; margin-right: 12px; }
#slider { position: absolute; top: -9px; left: 24px; right: 24px; display: flex; }
.queue-row { display: flex; align-items: center; gap: 8px; border-top: 1px solid var(--bd-color); }
.queue-row button { background: none; color: var(--text-color); padding: 0; border: 0; cursor: pointer; }
.queue-item { flex: 1; min-width: 0; display: grid; gap: 4px; text-align: left; min-height: 64px; align-content: center; }
.queue-item[aria-current="true"] { color: var(--accent); }
.queue-item strong { font-size: 15px; }
.queue-item span { color: var(--text-color-secondary); font-size: 12px; }
.queue-remove { width: 44px; height: 44px; }
.drawer-body { width: 100%; height: 100%; overflow: auto; }
box-icon { border-radius: 50%; transition: background .2s; }
box-icon[role=button]:hover { background: var(--accent-subtle); cursor: pointer; }

@media (max-width: 930px) {
    .time { display: none; }
}
@media (max-width: 620px) {
    #player { bottom: calc(84px + env(safe-area-inset-bottom)); }
    #player { height: 63px; left: 50%; border-radius: 20px; }
    #player-ui { grid-template-columns: minmax(0,1fr) auto auto; padding-inline: 8px; }
    #left { gap: 6px; }
    #mid { gap: 0; }
    #mid > box-icon { width: 32px !important; height: 38px !important; }
    #album-cover { width: 42px; height: 42px; border-radius: 12px; }
    #player-ui #title { font-size: 13px; }
    .player-extras box-icon[name=download] { display: none !important; }
    .player-extras > .colbox { display: none; }
    #full-cover { width: min(23vh, 48vw); align-self: center; }
    #full-title { font-size: 20px; }
    #full-artist { font-size: 15px; }
    .full-controllers box-icon { width: 48px !important; height: 48px !important; }
    .lyric { font-size: 24px; margin-bottom: 8px; }
    .full-translate-lyric { font-size: 18px; }
}
</style>
