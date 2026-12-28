import { isAxiosError } from 'axios'
import axios from '@/utils/request'
import type { LibraryItem, PlaylistDetail, SongRef } from '../../../shared/contracts'
export type { LibraryItem, PlaylistDetail } from '../../../shared/contracts'

export const pageSize = 30

export const playlists = {
  async mine(signal?: AbortSignal) {
    const { data } = await axios.post<{ list: LibraryItem[] }>('/api/playlist', {}, { signal })
    return data.list
  },
  async detail(id: number, signal: AbortSignal) {
    const { data } = await axios.post<PlaylistDetail>('/api/playlist/detail', { id }, { signal })
    return data
  },
  async songs(id: number, page: number, signal: AbortSignal) {
    const offset = (page - 1) * pageSize
    const { data } = await axios.post<{ songs: SongRef[] }>('/api/playlist/song', { id, offset }, { signal })
    return data.songs
  },
  async create(name: string, privacy: 0 | 10) {
    const { data } = await axios.post<{ id: number }>('/api/playlist/create', { name, privacy })
    return data.id
  },
  rename: (id: number, name: string) => axios.post('/api/playlist/rename', { id, name }),
  delete: (id: number) => axios.post('/api/playlist/delete', { id }),
  track: (id: number, songId: number, op: 'add' | 'remove') =>
    axios.post('/api/playlist/track', { id, songId, op }),
  subscribe: (id: number, subscribed: boolean) => axios.post('/api/playlist/subscribe', { id, subscribed }),
}

export function playlistError(error: unknown) {
  if (isAxiosError(error)) {
    if (error.response?.status === 401) return '登录已失效，请重新登录'
    if (error.response?.status === 400) return '请检查歌单名称及参数'
    if (error.response?.data?.message) return String(error.response.data.message)
    if (error.code === 'ECONNABORTED') return '请求超时，请刷新查看最新状态'
  }
  return '暂时无法连接网易云音乐，请稍后重试'
}
