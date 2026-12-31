import { computed, ref, shallowRef, watch, type Ref } from 'vue'
import { isAxiosError } from 'axios'
import { usePlayerStore, type PlaylistItem } from '@/stores/player'
import { useLocalLibrary } from '@/stores/local'
import { fetchLyrics } from '@/services/lyrics.service'
import { parseLyrics } from '@/utils/lrc'
import axios from '@/utils/request'

export function usePlayback(fullscreen: Ref<boolean>, quality: () => string) {
  const player = usePlayerStore()
  const local = useLocalLibrary()
  const url = ref('')
  const cover = ref<string>()
  const error = ref('')
  const lyrics = shallowRef(parseLyrics({}))
  const lyricStatus = ref('')
  const album = computed(() => player.song && { ...player.song.album, cover: cover.value })

  // A rescan or tag edit can replace the index entry without changing playback.
  function watchArtwork(key: string) {
    return watch(() => local.byKey.get(key), async (_, __, onCleanup) => {
      cover.value = undefined
      let cancelled = false
      let src: string | undefined
      onCleanup(() => {
        cancelled = true
        if (src) URL.revokeObjectURL(src)
      })
      try {
        const art = await local.artwork(key)
        if (!cancelled && art) cover.value = src = URL.createObjectURL(art)
      } catch { /* Missing artwork does not prevent playback. */ }
    }, { immediate: true })
  }

  watch(() => player.revision, async (_, __, onCleanup) => {
    const song = player.song
    url.value = ''
    error.value = ''
    cover.value = song?.localKey ? undefined : song?.album.cover
    if (!song) return
    const controller = new AbortController()
    const { signal } = controller
    let audioSrc: string | undefined
    let stopArtwork: (() => void) | undefined
    onCleanup(() => {
      controller.abort()
      stopArtwork?.()
      if (audioSrc) URL.revokeObjectURL(audioSrc)
    })

    if (song.localKey) {
      const key = song.localKey
      try {
        const file = await local.file(key)
        if (signal.aborted) return
        url.value = audioSrc = URL.createObjectURL(file)
        stopArtwork = watchArtwork(key)
      } catch (reason) {
        if (signal.aborted) return
        const name = reason instanceof Error ? reason.name : ''
        error.value = name === 'NotAllowedError' || name === 'SecurityError'
          ? '请在本地音乐中重新授权文件夹后再播放'
          : '无法读取本地音频，请在本地音乐中检查授权并重新扫描'
      }
      return
    }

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

  const localTrack = computed(() => player.song?.localKey ? local.byKey.get(player.song.localKey) : undefined)
  watch([fullscreen, () => player.revision, localTrack], async ([visible], _, onCleanup) => {
    lyrics.value = parseLyrics({})
    lyricStatus.value = ''
    const song = player.song
    if (!visible || !song) return
    const controller = new AbortController()
    const { signal } = controller
    onCleanup(() => controller.abort())
    lyricStatus.value = '正在加载歌词…'
    try {
      const data = song.localKey ? await local.lyrics(song.localKey) : await fetchLyrics(song.id, signal)
      if (signal.aborted) return
      lyrics.value = parseLyrics(data)
      lyricStatus.value = lyrics.value.lines.length || lyrics.value.untimed.length
        ? '' : song.localKey ? '暂无本地歌词，可在歌曲旁放置同名 .lrc 文件' : '暂无歌词'
    } catch {
      if (!signal.aborted) lyricStatus.value = '歌词加载失败，请重新打开'
    }
  }, { immediate: true })

  return { url, album, error, lyrics, lyricStatus }
}
