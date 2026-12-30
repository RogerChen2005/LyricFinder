<template>
    <el-container class="folder-lyrics" :class="{ embedded: scope }">
        <el-main v-if="!supported" class="unsupported">
            <el-empty description="浏览器不支持 File System Access API，请使用 Chrome 或 Edge" />
        </el-main>
        <el-main v-else class="body">
            <div class="header">
                <el-button v-if="!scope" type="primary" @click="selectFolder" :disabled="busy">选择文件夹</el-button>
                <el-text v-if="scope" class="range">{{ scope.name }} · 已选 {{ total }} 首</el-text>
                <el-text v-else>{{ dirName }}</el-text>
                <el-text v-if="scanning" role="status">正在匹配 {{ matches.length }} / {{ total }}</el-text>
                <el-button v-if="matches.some(row => row.status === 'searchError')" :disabled="busy"
                    @click="retrySearch">重试搜索失败项</el-button>
                <el-button v-if="matches.length" type="success" style="margin-left: auto;"
                    @click="downloadSelected" :disabled="busy || !eligible.length" :loading="downloading">
                    下载勾选歌词 ({{ eligible.length }})
                </el-button>
            </div>
            <p v-if="scope" class="hint">仅搜索所选歌曲的歌名和歌手。勾选后点击下载，授权将同名 .lrc 写入各自的歌曲目录，已有歌词会跳过。</p>
            <p v-else class="hint">在本地读取音频标签，将歌名（缺失时使用文件名）和歌手提交搜索。已有同名歌词会跳过。请核对匹配结果后勾选。</p>

            <el-table v-if="matches.length" ref="table" :data="matches" row-key="fileName"
                @selection-change="onSelection" :header-cell-style="{ background: 'var(--bg-color)' }">
                <el-table-column type="selection" width="48" :selectable="selectable" />
                <el-table-column :label="compact ? '本地文件 / 匹配结果' : '本地文件'" :min-width="compact ? 126 : 190">
                    <template #default="{ row }">
                        <div class="path">{{ row.fileName }}</div>
                        <div class="hint">{{ [row.title, row.artist, row.album].filter(Boolean).join(' · ') }}</div>
                        <div v-if="compact && row.candidate" class="result">
                            {{ row.candidate.title }}
                            <div class="hint">{{ formatArtists(row.candidate) }} · {{ row.candidate.album.name }}</div>
                        </div>
                    </template>
                </el-table-column>
                <el-table-column v-if="!compact" label="匹配结果" min-width="190">
                    <template #default="{ row }">
                        <template v-if="row.candidate">
                            <div>{{ row.candidate.title }}</div>
                            <div class="hint">{{ formatArtists(row.candidate) }} · {{ row.candidate.album.name }}</div>
                        </template>
                        <span v-else>—</span>
                    </template>
                </el-table-column>
                <el-table-column v-if="!compact" label="状态" width="120">
                    <template #default="{ row }">
                        <el-tag :type="statusType(row)">{{ statusLabel(row) }}</el-tag>
                    </template>
                </el-table-column>
                <el-table-column :fixed="compact ? false : 'right'" label="操作" :width="compact ? 96 : 150">
                    <template #default="{ row, $index }">
                        <el-tag v-if="compact" :type="statusType(row)">{{ statusLabel(row) }}</el-tag>
                        <el-button v-if="row.status === 'review'" link type="primary" :disabled="busy"
                            @click="row.status = 'ready'">确认</el-button>
                        <el-button v-if="row.status !== 'done' && row.status !== 'skipped' && !(scope && row.status === 'readError')" link type="primary"
                            :disabled="busy" @click="editMatch(row)">修改</el-button>
                        <el-button link type="danger" :disabled="busy" @click="removeMatch(row, $index)">移除</el-button>
                    </template>
                </el-table-column>
            </el-table>
        </el-main>
    </el-container>

    <el-dialog v-model="dialog.show" title="手动匹配" width="min(700px, 95vw)" append-to-body @close="searchRequest?.abort()">
        <el-input v-model="dialog.key" placeholder="搜索关键词" @keyup.enter="searchPage(1)">
            <template #append><el-button @click="searchPage(1)">搜索</el-button></template>
        </el-input>
        <el-table :data="dialog.results" style="margin-top: 12px;" v-loading="dialog.loading" empty-text="无匹配结果">
            <el-table-column prop="title" label="名称" />
            <el-table-column label="歌手">
                <template #default="{ row }">{{ formatArtists(row) }}</template>
            </el-table-column>
            <el-table-column prop="album.name" label="专辑" />
            <el-table-column label="操作" width="80">
                <template #default="{ row }">
                    <el-button link type="primary" @click="chooseMatch(row)">选择</el-button>
                </template>
            </el-table-column>
        </el-table>
        <el-pagination v-if="dialog.total > 30" style="margin-top: 12px; justify-content: center;"
            :current-page="dialog.page" @current-change="searchPage" :page-size="30"
            background :layout="compact ? 'prev, next' : 'prev, pager, next'" :total="dialog.total" />
    </el-dialog>
</template>

<script setup lang="ts">
/// <reference lib="dom.asynciterable" />
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import axios from '@/utils/request'
import { ElMessage, type TableInstance } from 'element-plus'
import { parseBlob } from 'music-metadata'
import type { SongRef } from '../../../shared/contracts'
import { useAppStore } from '@/stores'
import { useMediaQuery } from '@/composables/useMediaQuery'
import type { ToolScope } from '@/local/tool-scope'
import { canPickDirectory, isCancelled, lyricFileName, pickDirectory, runBatch } from '@/services/files'
import { canDownload, matchScopedTracks, matchTrack, writeSelected, type MatchRow } from './folder-lyrics'

const props = defineProps<{ scope?: ToolScope }>()
const emit = defineEmits<{ changed: [paths: string[]]; writing: [active: boolean] }>()
const store = useAppStore()
const supported = !!props.scope || canPickDirectory()
const compact = useMediaQuery('(max-width: 810px)')
const dirName = ref('')
const matches = ref<MatchRow[]>([])
const total = ref(0)
const scanning = ref(false)
const downloading = ref(false)
const busy = computed(() => scanning.value || downloading.value)
const table = ref<TableInstance>()
const selected = ref<MatchRow[]>([])
const eligible = computed(() => selected.value.filter(canDownload))
const lifetime = new AbortController()
const { signal } = lifetime
let directory: FileSystemDirectoryHandle | undefined
let searchRequest: AbortController | undefined

onMounted(async () => {
    const { scope } = props
    if (!scope) return
    total.value = scope.tracks.length
    scanning.value = true
    try {
        await matchScopedTracks(scope, signal, findMatch, row => matches.value.push(row))
    } finally {
        scanning.value = false
    }
})

onBeforeUnmount(() => {
    lifetime.abort()
    searchRequest?.abort()
})

const labels = {
    ready: '待下载', review: '待确认', unmatched: '无匹配', readError: '读取失败',
    searchError: '搜索失败', saving: '写入中', done: '已完成', skipped: '已存在',
    empty: '暂无歌词', failed: '下载失败'
}

function statusLabel(row: MatchRow) {
    return labels[row.status]
}

function statusType(row: MatchRow) {
    if (row.status === 'done') return 'success'
    if (['failed', 'readError', 'searchError'].includes(row.status)) return 'danger'
    if (['review', 'unmatched', 'empty'].includes(row.status)) return 'warning'
    return 'info'
}

function selectable(row: MatchRow) {
    return !busy.value && canDownload(row)
}

function onSelection(rows: MatchRow[]) {
    selected.value = rows
}

function removeMatch(row: MatchRow, index: number) {
    table.value?.toggleRowSelection(row, false)
    matches.value.splice(index, 1)
}

function formatArtists(song: SongRef) {
    return song.artists.map(a => a.name).join(', ')
}

async function search(key: string, page: number, signal: AbortSignal) {
    const { data } = await axios.post<{ songs: SongRef[]; count: number }>(
        '/api/search/song', { key, offset: (page - 1) * 30 }, { signal })
    return data
}

async function findMatch(row: MatchRow) {
    try {
        const { songs } = await search((row.title + ' ' + row.artist).trim(), 1, signal)
        Object.assign(row, matchTrack(row, songs))
    } catch {
        row.status = 'searchError'
    }
}

async function retrySearch() {
    scanning.value = true
    try {
        await runBatch(matches.value.filter(row => row.status === 'searchError'), findMatch, signal)
    } finally {
        scanning.value = false
    }
}

async function selectFolder() {
    if (busy.value) return
    scanning.value = true
    try {
        const picked = await pickDirectory()
        if (!picked || signal.aborted) return
        directory = picked
        dirName.value = picked.name
        matches.value = []
        selected.value = []
        total.value = 0
        const audio: FileSystemFileHandle[] = []
        const existing = new Set<string>()
        for await (const file of picked.values()) {
            if (signal.aborted) return
            if (file.kind !== 'file') continue
            if (/\.lrc$/i.test(file.name)) existing.add(file.name.normalize().toLowerCase())
            if (/\.(mp3|flac|wav|aac|ogg|m4a|wma|opus)$/i.test(file.name)) audio.push(file as FileSystemFileHandle)
        }
        total.value = audio.length
        if (!audio.length) ElMessage.info('当前目录没有支持的音频文件')
        await runBatch(audio, async file => {
            const row: MatchRow = {
                fileName: file.name, title: file.name.replace(/\.[^.]+$/, ''), artist: '', album: '', status: 'skipped'
            }
            if (!existing.has(lyricFileName(file.name).normalize().toLowerCase())) {
                try {
                    const { common } = await parseBlob(await file.getFile(), { skipCovers: true })
                    if (signal.aborted) return
                    row.title = common.title || row.title
                    row.album = common.album || ''
                    row.artist = common.artist || ''
                    await findMatch(row)
                } catch {
                    row.status = 'readError'
                }
            }
            matches.value.push(row)
        }, signal)
    } catch (error) {
        if (!isCancelled(error)) ElMessage.error('读取文件夹失败，请检查权限')
    } finally {
        scanning.value = false
    }
}

const dialog = reactive({
    show: false, key: '', loading: false, results: [] as SongRef[], total: 0, page: 1,
    target: undefined as MatchRow | undefined
})

function editMatch(row: MatchRow) {
    dialog.target = row
    dialog.key = (row.title + ' ' + row.artist).trim()
    dialog.show = true
    searchPage(1)
}

async function searchPage(page: number) {
    if (!dialog.key.trim()) return
    searchRequest?.abort()
    searchRequest = new AbortController()
    const { signal } = searchRequest
    dialog.loading = true
    dialog.results = []
    dialog.page = page
    try {
        const result = await search(dialog.key.trim(), page, signal)
        if (signal.aborted) return
        dialog.results = result.songs
        dialog.total = result.count
    } catch {
        if (!signal.aborted) {
            dialog.total = 0
            ElMessage.error('搜索失败，请重试')
        }
    } finally {
        if (!signal.aborted) dialog.loading = false
    }
}

function chooseMatch(song: SongRef) {
    const row = dialog.target
    if (!row) return
    table.value?.toggleRowSelection(row, false)
    row.candidate = song
    row.status = 'ready'
    dialog.show = false
}

async function downloadSelected() {
    const target = props.scope ?? directory
    if (busy.value || !target || !eligible.value.length) return
    downloading.value = true
    if (props.scope) emit('writing', true)
    try {
        const batch = eligible.value
        const { done, skipped, failed } = await writeSelected(batch, target, store.settings.tlyric, signal)
        if (props.scope && done) emit('changed', batch.filter(row => row.status === 'done').map(row => row.fileName))
        if (signal.aborted) return
        for (const row of [...selected.value]) {
            if (!canDownload(row)) table.value?.toggleRowSelection(row, false)
        }
        ElMessage({
            message: '写入 ' + done + '，跳过 ' + skipped + '，失败 ' + failed,
            type: failed ? 'error' : skipped ? 'warning' : 'success'
        })
    } catch (error) {
        if (!signal.aborted) ElMessage.error(error instanceof Error ? error.message : '无法写入，请检查文件夹权限')
    } finally {
        downloading.value = false
        if (props.scope) emit('writing', false)
    }
}
</script>

<style scoped>
.folder-lyrics {
    padding: 20px;
    overflow: auto;
    height: 100%;
}

.folder-lyrics.embedded {
    display: block;
    padding: 0;
    height: auto;
}

.embedded .body { padding: 0; }
.range, .path { overflow-wrap: anywhere; }
.result { margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--bd-color); }

.header {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
}

.hint {
    font-size: 12px;
    color: var(--text-color-secondary);
}

.unsupported {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 100%;
}

@media (max-width: 810px) {
    .folder-lyrics { padding: 8px; }
    .body { padding: 4px; }
    .header { gap: 8px; }
    .folder-lyrics :deep(.el-table .cell) { padding-inline: 6px; }
    .folder-lyrics :deep(.el-table .el-button) {
        display: flex;
        min-height: 32px;
        width: 100%;
        margin: 0;
    }
}
</style>
