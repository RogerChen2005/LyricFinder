import axios from '@/utils/request'
import { exportLyrics, type Lyrics } from '@/utils/lrc'

export async function fetchLyrics(id: number, signal?: AbortSignal): Promise<Lyrics> {
  const { data } = await axios.post<Lyrics>('/api/song/lyric', { id }, { signal })
  return {
    lyric: typeof data?.lyric === 'string' ? data.lyric : undefined,
    tlyric: typeof data?.tlyric === 'string' ? data.tlyric : undefined
  }
}

export async function lyricBlob(id: number, translate: boolean, signal?: AbortSignal): Promise<Blob | null> {
  const text = exportLyrics(await fetchLyrics(id, signal), translate)
  return text.trim() ? new Blob([text], { type: 'text/plain;charset=utf-8' }) : null
}
