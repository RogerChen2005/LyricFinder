<template>
  <section class="account">
    <h1>账户</h1>
    <article v-if="profile">
      <el-avatar :size="72" :src="profile.avatarUrl" />
      <div class="identity">
        <h2>{{ profile.nickname }} <el-tag v-if="profile.isvip" size="small">VIP</el-tag></h2>
        <p>{{ profile.signature || '已登录网易云音乐' }}</p>
      </div>
      <el-button :loading="busy" @click="run('refresh')">刷新</el-button>
      <el-popconfirm @confirm="run('logout')" title="确认退出登录？" confirm-button-text="退出" cancel-button-text="取消">
        <template #reference><el-button type="danger" plain :disabled="busy">退出登录</el-button></template>
      </el-popconfirm>
    </article>
    <article v-else>
      <div class="identity">
        <h2>访客模式</h2>
        <p>扫码登录后，可以同步和管理自己的网易云歌单。</p>
      </div>
      <el-button type="primary" @click="router.push('/login')">扫码登录</el-button>
    </article>
    <article class="details">
      <h2>曲库访问</h2>
      <p v-if="session.serverConfigured">仅在获取播放和下载音频地址时使用服务端账号。</p>
      <p>{{ profile ? '搜索、歌词、专辑等使用当前个人账号。' : '当前匿名浏览，部分内容可能不可用。' }}</p>
      <p>每日推荐、最近播放和歌单修改只使用个人账号。退出登录会清除本次会话。</p>
      <router-link v-if="profile" to="/list">管理我的歌单 →</router-link>
    </article>
  </section>
</template>

<script setup lang="ts">
import { ElPopconfirm, ElMessage } from 'element-plus'
import 'element-plus/es/components/popconfirm/style/css'
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import { useSessionStore } from '@/stores/session'

const session = useSessionStore()
const { profile } = storeToRefs(session)
const router = useRouter()
const busy = ref(false)
async function run(action: 'refresh' | 'logout') {
  busy.value = true
  try {
    await session[action]()
    ElMessage.success(action === 'refresh' ? '资料已刷新' : '已退出登录')
  } catch {
    ElMessage.error('操作失败，请重试')
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.account { max-width: 760px; padding: 16px clamp(16px, 3vw, 36px) var(--scroll-tail); color: var(--text-color); }
h1 { font-size: 24px; }
h2 { font-size: 17px; margin: 0; }
article { display: flex; flex-wrap: wrap; gap: 14px; align-items: center; background: var(--surface); border: 1px solid var(--bd-color); border-radius: var(--radius-lg); padding: 24px; margin-top: 22px; }
.identity { flex: 1; min-width: 170px; overflow-wrap: anywhere; }
.details { display: block; }
a { display: inline-block; margin-top: 16px; color: var(--accent); font-size: 14px; }
p { margin: 7px 0 0; font-size: 14px; color: var(--text-color-secondary); line-height: 1.65; }
</style>
