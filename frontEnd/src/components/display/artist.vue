<template>
    <el-container class="container">
        <el-main v-loading="loading" style="padding: 24px var(--inset) var(--scroll-tail); overflow: auto;">
            <div class="detail-header">
                <img v-if="detail.pic" alt="" class="detail-cover artist-cover" :src="detail.pic" />
                <div class="detail-meta">
                    <div class="detail-type">歌手</div>
                    <div class="detail-name">{{ detail.name }}</div>
                    <el-button @click="listen_all" type="primary" style="margin-top: 16px;">
                        <app-icon name='add-to-queue' color="#fff" style="margin-right: 6px;"></app-icon>播放热门歌曲
                    </el-button>
                </div>
            </div>
            <el-tabs v-model="activeName">
                <el-tab-pane label="热门歌曲" name="song">
                    <SongTable :list="list"></SongTable>
                </el-tab-pane>
                <el-tab-pane label="专辑" name="album">
                    <div class="card-grid">
                        <el-card role="link" tabindex="0" @click="display_album(item)" @keydown.enter="display_album(item)" v-for="item in albums" :key="item.id" class="songlist_card"
                            :body-style="{ padding: '0' }" shadow="never">
                            <img alt="" loading="lazy" class="card-cover" :src="item.cover_img">
                            <div class="card-info">
                                <p class="card-name">{{ item.name }}</p>
                                <p class="card-meta">{{ item.artist }} · {{ item.count }}首</p>
                            </div>
                        </el-card>
                    </div>
                    <el-footer class="footer" height="50px">
                        <el-pagination v-model:current-page="page"
                            :default-page-size="30" background :pager-count="5" layout="prev, pager, next" :total="count" />
                    </el-footer>
                </el-tab-pane>
                <el-tab-pane label="简介" name="description">
                    <div class="description-text">{{ detail.description || '暂无简介' }}</div>
                </el-tab-pane>
            </el-tabs>
        </el-main>
    </el-container>
</template>

<script setup lang="ts">
import { ElCard } from 'element-plus'
import 'element-plus/es/components/card/style/css'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { usePlayerStore } from '@/stores/player'
import type { SongRef, ArtistDetail, SearchAlbum } from '../../../../shared/contracts'
import axios from '@/utils/request'
import SongTable from './SongTable.vue'

const player = usePlayerStore()
const route = useRoute()
const router = useRouter()

const id = computed(() => Number(route.query.id))
const count = ref(0)
const list = ref<SongRef[]>([])
const loading = ref(true)
const detail = ref<Partial<ArtistDetail>>({})
const albums = ref<SearchAlbum[]>([])
const activeName = ref('song')
const page = ref(1)

function listen_all() {
    player.listen_all(list.value)
}

watch(id, async (value, _, cleanup) => {
    const controller = new AbortController()
    const { signal } = controller
    cleanup(() => controller.abort())
    activeName.value = 'song'
    page.value = 1
    loading.value = true
    detail.value = {}
    list.value = []
    try {
        const { data } = await axios.post<{ info: ArtistDetail; songs: SongRef[] }>('/api/artist/info', { id: value }, { signal })
        if (!signal.aborted) {
            detail.value = data.info
            list.value = data.songs
        }
    } catch {
        if (!signal.aborted) detail.value = { name: '歌手加载失败' }
    } finally {
        if (!signal.aborted) loading.value = false
    }
}, { immediate: true })

watch([id, page], async ([value, index], _, cleanup) => {
    const controller = new AbortController()
    const { signal } = controller
    cleanup(() => controller.abort())
    albums.value = []
    try {
        const { data } = await axios.post<{ albums: SearchAlbum[]; count: number }>('/api/artist/album', {
            id: value, offset: (index - 1) * 30,
        }, { signal })
        if (!signal.aborted) {
            albums.value = data.albums
            count.value = data.count
        }
    } catch {
        if (!signal.aborted) count.value = 0
    }
}, { immediate: true })

function display_album(item: { id: number }) {
    router.push({ path: '/album', query: { id: item.id } })
}
</script>

<style scoped>
.detail-header {
    display: flex;
    gap: 24px;
    margin-bottom: 28px;
}

.detail-cover {
    width: clamp(90px, 18vw, 200px);
    height: clamp(90px, 18vw, 200px);
    border-radius: var(--radius-lg);
    object-fit: cover;
    box-shadow: var(--shadow-lg);
    flex-shrink: 0;
}

.artist-cover {
    border-radius: 50%;
}

.detail-meta {
    min-width: 0;
    overflow-wrap: anywhere;
    display: flex;
    flex-direction: column;
    justify-content: center;
}

.detail-type {
    font-size: 12px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 1px;
    color: var(--accent);
    margin-bottom: 8px;
}

.detail-name {
    font-size: clamp(20px, 3vw, 28px);
    font-weight: 700;
    color: var(--text-color);
    letter-spacing: -0.5px;
    line-height: 1.2;
}

.card-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
}

.card-cover {
    width: 100%;
    aspect-ratio: 1;
    object-fit: cover;
    border-radius: var(--radius-md) var(--radius-md) 0 0;
    display: block;
}

.card-info {
    padding: 12px;
}

.card-name {
    margin: 0;
    font-size: 13px;
    font-weight: 500;
    color: var(--text-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.card-meta {
    margin: 4px 0 0;
    font-size: 11px;
    color: var(--text-color-tertiary);
}

.description-text {
    font-size: 14px;
    line-height: 1.8;
    color: var(--text-color-secondary);
    max-width: 600px;
}
</style>
