<template>
    <el-container class="container">
        <el-main v-loading="loading" style="padding: 24px var(--inset) var(--scroll-tail); overflow: auto;">
            <div class="detail-header">
                <img v-if="detail.cover_img" alt="" class="detail-cover" :src="detail.cover_img" />
                <div class="detail-meta">
                    <div class="detail-type">专辑</div>
                    <div class="detail-name">{{ detail.name }}</div>
                    <div class="detail-count">共 {{ detail.count }} 首</div>
                    <el-button @click="listen_all" type="primary" style="margin-top: 16px;">
                        <app-icon name='add-to-queue' color="#fff" style="margin-right: 6px;"></app-icon>播放全部
                    </el-button>
                </div>
            </div>
            <el-tabs v-model="activeName">
                <el-tab-pane label="歌曲" name="song">
                    <SongTable :list="list"></SongTable>
                </el-tab-pane>
                <el-tab-pane label="简介" name="description">
                    <div class="description-text">{{ detail.description }}</div>
                </el-tab-pane>
            </el-tabs>
        </el-main>
    </el-container>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { usePlayerStore } from '@/stores/player'
import type { SongRef, AlbumDetail } from '../../../../shared/contracts'
import axios from '@/utils/request'
import SongTable from './SongTable.vue'

const player = usePlayerStore()
const route = useRoute()



const list = ref<SongRef[]>([])
const loading = ref(true)
const detail = ref<Partial<AlbumDetail>>({})
const activeName = ref('song')

function listen_all() {
    player.listen_all(list.value)
}

watch(() => route.query.id, async (id, _, cleanup) => {
    const controller = new AbortController()
    const { signal } = controller
    cleanup(() => controller.abort())
    loading.value = true
    try {
        const { data } = await axios.post('/api/album', { id: Number(id) }, { signal })
        if (!signal.aborted) {
            detail.value = data.detail
            list.value = data.songs
        }
    } catch {
        if (!signal.aborted) {
            detail.value = { name: '专辑加载失败' }
            list.value = []
        }
    } finally {
        if (!signal.aborted) loading.value = false
    }
}, { immediate: true })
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

.detail-count {
    font-size: 13px;
    color: var(--text-color-tertiary);
    margin-top: 8px;
}

.description-text {
    font-size: 14px;
    line-height: 1.8;
    color: var(--text-color-secondary);
    max-width: 600px;
}
</style>
