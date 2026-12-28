<template>
    <el-container id="main_content" class="container" :class="{ compact }">
        <el-header height="auto" style="margin-bottom: 20px;">
            <div style="font-size: 20px; font-weight: 600; color: var(--text-color);">下载管理</div>
            <div style="font-size: 13px; color: var(--text-color-secondary); margin-top: 4px;">管理你的下载队列</div>
        </el-header>
        <el-main style="padding: 0;">
            <section v-for="section in sections" :key="section.title" class="download-section" :aria-label="section.title">
                <div class="section-header">
                    <div class="section-title">{{ section.title }}</div>
                    <el-tag size="small" :type="section.completed ? 'success' : 'info'">{{ section.rows.length }}</el-tag>
                </div>
                <div class="download-table-wrapper">
                    <template v-if="compact">
                        <p v-if="!section.rows.length" class="empty">{{ section.empty }}</p>
                        <ul v-else class="track-list">
                            <li v-for="(row, index) in section.rows" :key="row.id + '-' + index">
                                <div class="track-info">
                                    <div class="track-title">{{ row.title }}</div>
                                    <div class="artist">{{ row.artists }}</div>
                                </div>
                                <el-button v-if="!section.completed && row.status === 0" link type="danger"
                                    :aria-label="'移除 ' + row.title" @click="removeRow(index)">移除</el-button>
                                <div class="track-status">
                                    <span v-if="row.notice" class="warning">{{ row.notice }}</span>
                                    <span v-else-if="section.completed" class="success">已完成</span>
                                    <span v-else-if="row.status === 0">等待下载…</span>
                                    <span v-else-if="row.status === 1">等待服务器…</span>
                                    <div v-else class="progress-row">
                                        <el-progress :percentage="row.progress" :stroke-width="6" :show-text="false" />
                                        <span>{{ row.progress }}%</span>
                                    </div>
                                </div>
                            </li>
                        </ul>
                    </template>
                    <el-table v-else :data="section.rows" style="width: 100%;" :empty-text="section.empty" :header-cell-style="tableHeaderStyle">
                        <el-table-column prop="title" label="名称" min-width="200" />
                        <el-table-column prop="artists" label="歌手" min-width="120" />
                        <el-table-column prop="album" label="专辑" min-width="120" />
                        <el-table-column fixed="right" label="状态" :width="section.completed ? 160 : 280">
                            <template #default="{ row, $index }">
                                <template v-if="section.completed">
                                    <span v-if="row.notice" class="warning">{{ row.notice }}</span>
                                    <el-tag v-else type="success" size="small">已完成</el-tag>
                                </template>
                                <div v-else-if="row.status === 0" class="status-row">
                                    <span :class="{ warning: row.notice }">{{ row.notice || '等待下载…' }}</span>
                                    <el-button link type="danger" size="small" @click="removeRow($index)">移除</el-button>
                                </div>
                                <div v-else-if="row.status === 1" class="status-row">等待服务器...</div>
                                <div v-else class="progress-row">
                                    <el-progress :percentage="row.progress" :stroke-width="6" :show-text="false" />
                                    <span>{{ row.progress }}%</span>
                                </div>
                            </template>
                        </el-table-column>
                    </el-table>
                </div>
            </section>
        </el-main>
        <el-footer height="auto" style="margin-top: 20px; padding: 0;">
            <el-button @click="download" type="primary">
                <app-icon name="download" color="#fff" style="margin-right: 6px;"></app-icon>
                开始下载
            </el-button>
        </el-footer>
    </el-container>
</template>

<script setup lang="ts">
import { ElProgress } from 'element-plus'
import 'element-plus/es/components/progress/style/css'
import { computed } from 'vue'
import { useMediaQuery } from '@/composables/useMediaQuery'
import { useAppStore } from '@/stores'

const store = useAppStore()
const sections = computed(() => [
    { title: '下载队列', completed: false, empty: '暂无待下载任务', rows: store.queue.items },
    { title: '已完成', completed: true, empty: '暂无已完成任务', rows: store.queue.completedItems }
])

const compact = useMediaQuery('(max-width: 620px)')

const tableHeaderStyle = {
    background: 'var(--bg-color)',
    color: 'var(--text-color-secondary)',
    fontWeight: '500',
    fontSize: '12px',
    textTransform: 'uppercase',
    letterSpacing: '0.5px'
}

function removeRow(index: number) {
    store.queue.remove(index)
}

function download() {
    store.queue.downloadAll()
}
</script>

<style scoped>
.warning { color: var(--warning); font-size: 12px; }
.success { color: var(--success); }

#main_content {
    display: block;
    overflow: auto;
    padding: 24px var(--inset) var(--scroll-tail);
    text-align: left;
    height: 100%;
}

.download-section {
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.download-section + .download-section { margin-top: 24px; }

.section-header {
    display: flex;
    align-items: center;
    gap: 8px;
}

.section-title {
    color: var(--text-color);
    font-size: 15px;
    font-weight: 600;
}

.download-table-wrapper {
    border: 1px solid var(--bd-color);
    border-radius: var(--radius-md);
    overflow: hidden;
}

.status-row,
.progress-row {
    display: flex;
    align-items: center;
    gap: 12px;
    color: var(--text-color-secondary);
    font-size: 13px;
}

.progress-row .el-progress {
    width: 80%;
    min-width: 120px;
}

#main_content.compact { padding: var(--inset) var(--inset) var(--scroll-tail); }
.compact .el-header { padding: 0; }
.compact .el-footer .el-button { width: 100%; min-height: 44px; }
.compact .progress-row .el-progress { flex: 1; min-width: 0; }
.empty {
    text-align: center;
    font-size: 13px;
    color: var(--text-color-secondary);
    margin: 20px 0;
}

.track-list {
    list-style: none;
    margin: 0;
    padding: 0;
}

.track-list li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 6px 12px;
    align-items: center;
    padding: 12px 14px;
    overflow-wrap: anywhere;
}

.track-list li + li { border-top: 1px solid var(--bd-color); }
.track-list .el-button { min-height: 44px; min-width: 44px; }
.track-title { font-size: 15px; font-weight: 600; }
.artist { font-size: 13px; margin-top: 3px; color: var(--text-color-secondary); }
.track-status { grid-column: 1 / -1; font-size: 12px; color: var(--text-color-secondary); }
</style>
