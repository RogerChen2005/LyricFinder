<template>
  <main class="login">
    <section class="card glass">
      <img :src="iconImg" alt="" width="42" height="42" />
      <h1>登录网易云音乐</h1>
      <p>扫码后可管理个人歌单、查看每日推荐和最近播放。</p>
      <div class="code" v-loading="status === 'loading'" aria-live="polite">
        <img v-if="qrimg && !failed" :src="qrimg" alt="网易云音乐登录二维码" width="194" height="194" />
        <div v-if="failed || status === 'scanned'" class="overlay">
          <strong>{{ statusText }}</strong>
          <el-button v-if="failed" type="primary" @click="start">刷新二维码</el-button>
        </div>
      </div>
      <div class="hint">使用网易云音乐 App 扫一扫，在手机上确认登录</div>
      <p>登录凭证在此服务端内存中临时保存，最长 24 小时。请仅在信任的站点登录。</p>
      <el-button text @click="router.replace('/')">返回发现</el-button>
    </section>
  </main>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import type { UserInfo } from '../../../shared/contracts'
import { useSessionStore } from '@/stores/session'
import api from '@/utils/request'
import iconImg from '@/assets/icon.png'

const session = useSessionStore()
const router = useRouter()
const qrimg = ref('')
const status = ref<'loading' | 'waiting' | 'scanned' | 'expired' | 'error'>('loading')
const failed = computed(() => status.value === 'expired' || status.value === 'error')
const statusText = computed(() => status.value === 'expired' ? '二维码已过期' :
  status.value === 'scanned' ? '已扫码，请在手机上确认' : '登录请求失败')
let timer: ReturnType<typeof setTimeout>
let active: AbortController | undefined

function stop() {
  clearTimeout(timer)
  active?.abort()
}

async function start() {
  stop()
  active = new AbortController()
  const { signal } = active
  status.value = 'loading'
  qrimg.value = ''
  try {
    const { data } = await api.post<{ qrimg: string }>('/api/auth/qr', {}, { signal })
    if (signal.aborted) return
    qrimg.value = data.qrimg
    status.value = 'waiting'
    timer = setTimeout(() => poll(signal), 1500)
  } catch {
    if (!signal.aborted) status.value = 'error'
  }
}

async function poll(signal: AbortSignal) {
  try {
    const { data } = await api.post<{ code: number; profile?: UserInfo }>('/api/auth/qr/check', {}, { signal })
    if (signal.aborted) return
    if (data.code === 800) {
      status.value = 'expired'
    } else if (data.code === 803 && data.profile) {
      session.update(data.profile)
      await router.replace('/list')
    } else {
      if (data.code === 802) status.value = 'scanned'
      timer = setTimeout(() => poll(signal), 1500)
    }
  } catch {
    if (!signal.aborted) status.value = 'error'
  }
}

onMounted(start)
onUnmounted(stop)
</script>

<style scoped>
.login { display: grid; place-items: center; height: 100%; overflow: auto; }
.card {
  box-sizing: border-box;
  width: min(420px, 95%);
  padding: 32px;
  border-radius: var(--radius-xl);
  background: var(--glass);
  text-align: center;
  color: var(--text-color);
}
h1 { font-size: 22px; margin: 14px 0 6px; }
p { font-size: 13px; color: var(--text-color-secondary); line-height: 1.65; }
.hint { font-size: 14px; }
.code { position: relative; margin: 24px auto; background: white; width: 204px; height: 204px; border-radius: 12px; display: grid; place-items: center; }
.overlay { position: absolute; inset: 0; background: rgba(255,255,255,.94); color: #212135; display: grid; align-content: center; justify-items: center; gap: 16px; }
</style>
