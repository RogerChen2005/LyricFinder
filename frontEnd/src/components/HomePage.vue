<template>
  <div class="discover">
    <header class="heading">
      <h1>发现音乐</h1>
      <div class="segments glass" role="group" aria-label="推荐分类">
        <button v-for="tab in tabs" :key="tab.key" :aria-pressed="tab.key === source" @click="source = tab.key">
          {{ tab.label }}
        </button>
      </div>
    </header>

    <el-empty v-if="needsLogin" description="登录后即可查看个人推荐和播放记录">
      <el-button type="primary" @click="router.push('/login')">扫码登录</el-button>
    </el-empty>
    <div v-else v-loading="loading" class="feed">
      <div v-if="!loading && source === 'discover' && (featured || !sections.length)" class="feature">
        <img v-if="featured?.cover_img" class="wash" :src="featured.cover_img" alt="" />
        <div class="feature-copy">
          <div class="feature-label">{{ featured ? '精选歌单' : '本地音乐工具' }}</div>
          <h2>{{ featured?.name || '为本地音乐匹配歌词' }}</h2>
          <router-link class="glass feature-action" :to="featured ? { path: '/playlist', query: { id: featured.id } } : '/tools/FolderLyric'">
            <box-icon :name="featured ? 'playlist' : 'music'" size="19px" />
            {{ featured ? '查看歌单' : '打开歌词工具' }}
          </router-link>
        </div>
        <div class="album-art" aria-hidden="true">
          <div class="record"></div>
          <div class="sleeve">
            <img v-if="featured?.cover_img" :src="featured.cover_img" alt="" />
            <box-icon v-else name="music" type="solid" size="54%" color="white" />
          </div>
        </div>
      </div>
      <div v-if="!loading && !sections.length" class="status">
        <p>{{ failed ? '暂时无法加载推荐，请检查网络或稍后重试。' : '暂时没有内容' }}</p>
        <el-button @click="refresh++">重新加载</el-button>
      </div>
      <section v-for="(section, i) in sections" :key="i">
        <header class="section-title">
          <h2>{{ section.title || (section.type === 'song' ? '推荐歌曲' : '推荐歌单') }}</h2>
          <el-button v-if="section.type === 'song'" type="primary" link @click="player.listen_all(section.items)">
            <box-icon name="play" size="22px" />播放全部
          </el-button>
        </header>
        <SongTable v-if="section.type === 'song'" :list="section.items" />
        <div v-else class="albums">
          <router-link v-for="item in section.items" :key="item.id" :to="{ path: '/playlist', query: { id: item.id } }">
            <img loading="lazy" alt="" :src="item.cover_img" />
            <span>{{ item.name }}</span>
          </router-link>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useSessionStore } from '@/stores/session'
import { usePlayerStore } from '@/stores/player'
import type { DiscoverResult, DiscoverSection, SongRef } from '../../../shared/contracts'
import api from '@/utils/request'
import SongTable from './display/SongTable.vue'

const session = useSessionStore()
const player = usePlayerStore()
const router = useRouter()
const tabs = [
    { label: '精选', key: 'discover' },
    { label: '每日推荐', key: 'daily' },
    { label: '最近播放', key: 'recent' },
] as const
const source = ref<'discover' | 'daily' | 'recent'>('discover')
const needsLogin = computed(() => !session.loggedIn && source.value !== 'discover')
const refresh = ref(0)
const loading = ref(false)
const failed = ref(false)
const sections = ref<DiscoverSection[]>([])

const featured = computed(() => {
    const playlists = sections.value.find(section => section.type === 'playlist')
    return playlists?.items[0]
})

watch([source, () => session.profile?.userid, refresh], async ([tab], _, cleanup) => {
    sections.value = []
    if (needsLogin.value) return
    const controller = new AbortController()
    const { signal } = controller
    cleanup(() => controller.abort())
    loading.value = true
    failed.value = false
    try {
        if (tab === 'discover') {
            const { data } = await api.post<DiscoverResult>('/api/discover', {}, { signal })
            if (!signal.aborted) sections.value = data.sections
        } else {
            const { data } = await api.post<{ songs: SongRef[] }>('/api/discover/' + tab, {}, { signal })
            if (!signal.aborted && data.songs.length) {
                sections.value = [{ title: tab === 'daily' ? '每日推荐' : '最近播放', type: 'song', items: data.songs }]
            }
        }
    } catch {
        if (!signal.aborted) failed.value = true
    } finally {
        if (!signal.aborted) loading.value = false
    }
}, { immediate: true })
</script>

<style scoped>
.discover { height: 100%; overflow: auto; padding: 26px var(--inset) 106px; box-sizing: border-box; }
.feed { min-height: 230px; }
.heading, .section-title { display: flex; align-items: center; gap: 12px; justify-content: space-between; }
.heading { margin-bottom: 22px; flex-wrap: wrap; }
h1, h2 { color: var(--text-color); margin: 0; letter-spacing: -.03em; }
h1 { font-size: 29px; }
h2 { font-size: 20px; }
.segments {
  display: flex;
  padding: 4px;
  gap: 2px;
  border-radius: 30px;
  background-color: var(--accent-subtle);
  box-shadow: inset 0 1px 2px var(--bd-color);
}
.segments button {
  border: none;
  border-radius: 24px;
  font-size: 14px;
  min-height: 34px;
  background: none;
  color: var(--text-color-secondary);
  padding: 0 18px;
  cursor: pointer;
  transition: background var(--transition-fast);
}
.segments button[aria-pressed=true] {
  color: var(--text-color);
  background: var(--glass-selected);
  font-weight: 600;
  box-shadow: inset 0 1px var(--glass-shine), var(--shadow-sm);
}
.feature {
  display: flex;
  align-items: center;
  position: relative;
  isolation: isolate;
  overflow: hidden;
  min-height: clamp(210px, 20vw, 282px);
  border-radius: 22px;
  background: radial-gradient(ellipse at 75% 0, #a68cf0, transparent 65%), linear-gradient(125deg,#324381,#6a65ba 54%,#db9cbd);
  color: white;
  box-shadow: var(--shadow-md);
}
.wash { position: absolute; inset: -15%; width: 130%; height: 130%; object-fit: cover; filter: blur(34px) saturate(1.4); z-index: -2; }
.feature::before {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(95deg, #0c122dab 0%, #161a364a 64%, transparent);
  z-index: -1;
}
.feature-copy { padding: 26px 4%; width: 51%; }
.feature-label { font-size: 13px; color: #ffffffda; margin-bottom: 9px; letter-spacing: .08em; font-weight: 500; }
.feature h2 {
  color: white;
  font-size: clamp(23px,2.3vw,36px);
  font-weight: 700;
  line-height: 1.28;
  text-shadow: 0 1px 7px #07112f40;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}
.feature-action {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  text-decoration: none;
  border-radius: 30px;
  font-size: 14px;
  font-weight: 550;
  color: white;
  background: #ffffff26;
  border-color: #ffffff48;
  box-shadow: inset 0 1px #ffffff29, 0 3px 16px #080a2e1c;
  padding: 10px 18px;
  margin-top: 24px;
}
.feature-action:hover { background: #ffffff40; }
.album-art {
  position: absolute;
  width: min(22%, 19vw, 224px);
  aspect-ratio: 1;
  right: 14%;
  bottom: 4%;
  transform: rotate(-8deg);
  filter: drop-shadow(0 12px 16px #070a2f38);
}
.sleeve, .record { display: grid; place-items: center; position: absolute; inset: 0; }
.sleeve {
  border-radius: 7%;
  overflow: hidden;
  background: linear-gradient(145deg, #53ccd8, #7773f8 50%, #f9aebc);
  box-shadow: inset 0 1px 2px #fff8, 3px 1px 8px #0509233d;
}
.sleeve img { width: 100%; height: 100%; object-fit: cover; }
.record {
  border-radius: 50%;
  transform: translateX(43%);
  background:
    repeating-radial-gradient(circle closest-side, transparent 0 2.5%, #ffffff14 2.65% 2.91%),
    conic-gradient(from 65deg,#141222, #353343 9%,#151521 19%,#484656 30%,#0f101a 45%,#282938 71%,#626075 80%,#171725 94%);
  box-shadow: inset 0 0 0 3px #171723;
}
.record::before { content: ''; width: 36%; aspect-ratio: 1; border-radius: 50%; background: radial-gradient(#151524 5%, #f1ece6 6%, #efa4b8 80%); }
.section-title { margin: 28px 0 16px; }
.albums { display: grid; gap: 22px 18px; grid-template-columns: repeat(auto-fill, minmax(146px, 1fr)); }
.albums a { font-size: 14px; color: var(--text-color); text-decoration: none; font-weight: 500; }
.albums a:hover { color: var(--accent); }
.albums img { width: 100%; display: block; aspect-ratio: 1; object-fit: cover; border-radius: var(--radius-md); box-shadow: var(--shadow-sm); transition: transform .18s; }
.albums a:hover img { transform: translateY(-3px); box-shadow: var(--shadow-md); }
.albums span { display: -webkit-box; margin-top: 9px; line-height: 1.5; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.status { text-align: center; font-size: 14px; color: var(--text-color-secondary); padding: 24px 0; }
@media (max-width: 690px) {
  .discover { padding-block: 18px 110px; }
  h1 { font-size: 24px; }
  .heading { gap: 16px; margin-bottom: 18px; }
  .segments { width: 100%; }
  .segments button { flex: 1; padding: 0 4px; min-height: 36px; }
  .feature { min-height: 175px; border-radius: 18px; }
  .feature-copy { padding-left: 6%; padding-block: 16px; width: 50%; }
  .feature h2 { font-size: 20px; }
  .feature-action { padding: 9px 11px; margin-top: 18px; font-size: 13px; }
  .album-art { width: 28%; bottom: 20%; }
  .albums { grid-template-columns: repeat(2,minmax(0,1fr)); gap: 14px; }
}
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
  .feature-action { background: #21233d; }
  .wash { display: none; }
}
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
  .feature-action { background: #373769; }
  .wash { display: none; }
}
</style>
