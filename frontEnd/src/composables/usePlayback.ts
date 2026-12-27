import { computed, ref, shallowRef, watch, type Ref } from 'vue'
import { isAxiosError } from 'axios'
import { usePlayerStore, type PlaylistItem } from '@/stores/player'
import { fetchLyrics } from '@/services/lyrics.service'
import { parseLyrics } from '@/utils/lrc'
import axios from '@/utils/request'

export function usePlayback(fullscreen: Ref<boolean>, quality: () => string) {
  const player = usePlayerStore()
  const url = ref('')
  const cover = ref<string>()
  const error = ref('')
  const lyrics = shallowRef(parseLyrics({}))
  const lyricStatus = ref('')
  const album = computed(() => player.song && { ...player.song.album, cover: cover.value })

  watch(() => player.revision, async (_, __, onCleanup) => {
    const song = player.song
    url.value = ''
    error.value = ''
    cover.value = song?.album.cover
    if (!song) return
    const controller = new AbortController()
    const { signal } = controller
    onCleanup(() => controller.abort())

    if (!cover.value) {
      axios.post<PlaylistItem>('/api/song/detail', { id: song.id }, { signal })
        .then(({ data }) => { if (!signal.aborted) cover.value = data.album?.cover })
        .catch(() => { /* A missing cover should not interrupt playback. */ })
    }

    try {
      const { data } = await axios.post<{ url: string | null }>('/api/song/url',
        { id: song.id, level: quality() }, { signal })
      if (signal.aborted) return
      if (data?.url) url.value = data.url
      else error.value = '暂无可播放的音源'
    } catch (reason) {
      if (signal.aborted) return
      error.value = isAxiosError(reason) && reason.response?.status === 403
        ? '当前账号没有播放权限'
        : '加载音频失败，请重试'
    }
  }, { immediate: true, flush: 'sync' })

  watch([fullscreen, () => player.song?.id], async ([visible, id], _, onCleanup) => {
    lyrics.value = parseLyrics({})
    lyricStatus.value = ''
    if (!visible || !id) return
    const controller = new AbortController()
    const { signal } = controller
    onCleanup(() => controller.abort())
    lyricStatus.value = '正在加载歌词…'
    try {
      const data = await fetchLyrics(id, signal)
      if (signal.aborted) return
      lyrics.value = parseLyrics(data)
      lyricStatus.value = lyrics.value.lines.length || lyrics.value.untimed.length ? '' : '暂无歌词'
    } catch {
      if (!signal.aborted) lyricStatus.value = '歌词加载失败，请重新打开'
    }
  }, { immediate: true })

  return { url, album, error, lyrics, lyricStatus }
}
