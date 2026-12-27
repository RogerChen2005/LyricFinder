import { ElMessage, ElNotification } from 'element-plus'
import { isAxiosError } from 'axios'
import type { SongRef } from '../../../shared/contracts'
import { loadSettings, type AppSettings } from '@/stores/settings'
import axios from '@/utils/request'
import { DirectoryWriter, isCancelled, lyricFileName, pickDirectory, runBatch, saveFile } from './files'
import { lyricBlob } from './lyrics.service'

const enum DownloadStatus {
  Waiting = 0,
  Preparing = 1,
  Downloading = 2
}

interface DownloadItem {
  id: number
  title: string
  album: string
  artists: string
  status: DownloadStatus
  progress: number
  notice?: string
}

interface PreparedFile {
  filename: string
  fileId: string
}

export class DownloadQueue {
  items: DownloadItem[] = []
  completedItems: DownloadItem[] = []
  private active?: AbortController

  constructor(private readonly settings = loadSettings) {}

  cancel(): void {
    this.active?.abort()
  }

  add(song: SongRef): void {
    if (this.items.some(item => item.id === song.id)) {
      ElMessage.info('歌曲已在下载队列中')
      return
    }
    this.items.push({
      id: song.id,
      title: song.title,
      album: song.album.name,
      artists: song.artists.map(artist => artist.name).join(' / '),
      status: DownloadStatus.Waiting,
      progress: 0
    })
    ElMessage.success('添加成功')
  }

  remove(index: number): void {
    if (this.items[index]?.status !== DownloadStatus.Waiting) return
    this.items.splice(index, 1)
    ElMessage.success('删除成功')
  }

  get length(): number {
    return this.items.length
  }

  async downloadAll(): Promise<void> {
    if (this.active) {
      ElMessage.warning('下载任务进行中')
      return
    }
    if (!this.items.length) {
      ElMessage.warning('没有待下载的任务')
      return
    }

    this.active = new AbortController()
    const { signal } = this.active
    try {
      let writer: DirectoryWriter | undefined
      try {
        const directory = await pickDirectory()
        if (signal.aborted) return
        if (directory) writer = new DirectoryWriter(directory, signal)
      } catch (error) {
        if (!signal.aborted && !isCancelled(error)) ElMessage.error('无法打开所选文件夹，请检查权限')
        return
      }

      const batch = [...this.items]
      for (const item of batch) {
        item.status = DownloadStatus.Preparing
        item.progress = 0
        item.notice = undefined
      }
      const settings = { ...this.settings() }
      let failed = 0
      let warnings = 0
      await runBatch(batch, async item => {
        try {
          await downloadItem(item, settings, signal, writer)
          if (signal.aborted) return
          if (item.notice) warnings++
          item.progress = 100
          this.items.splice(this.items.indexOf(item), 1)
          this.completedItems.unshift(item)
        } catch (error) {
          if (signal.aborted) return
          failed++
          item.status = DownloadStatus.Waiting
          item.progress = 0
          const status = isAxiosError(error) ? error.response?.status : undefined
          if (status === 403) item.notice = '当前账号没有下载权限'
          else if (status === 429) item.notice = '下载任务已满，请稍后重试'
          else item.notice = '下载失败，可重试'
        }
      }, signal)
      if (signal.aborted) return
      ElNotification({
        title: failed || warnings ? '请检查下载结果' : '下载完成',
        message: '成功 ' + (batch.length - failed - warnings) + '，跳过或部分完成 ' + warnings + '，失败 ' + failed,
        type: failed || warnings ? 'warning' : 'success'
      })
    } finally {
      if (signal.aborted) {
        for (const item of this.items) {
          item.status = DownloadStatus.Waiting
          item.progress = 0
        }
      }
      this.active = undefined
    }
  }
}

async function downloadItem(item: DownloadItem, settings: AppSettings, signal: AbortSignal, writer?: DirectoryWriter) {
  const { data } = await axios.post<PreparedFile>('/api/download/music', {
    query: { id: item.id },
    options: { mode: settings.mode, level: settings.level }
  }, { timeout: 180000, signal })
  signal.throwIfAborted()
  if (!data.fileId || !data.filename) throw new Error('Invalid download response')

  item.status = DownloadStatus.Downloading
  const music = await axios.post<Blob>('/api/file', { fileId: data.fileId }, {
    signal,
    timeout: 300000,
    responseType: 'blob',
    onDownloadProgress({ loaded, total }) {
      if (total) item.progress = Math.min(99, Math.floor(loaded / total * 100))
    }
  })
  signal.throwIfAborted()
  if (!music.data.size) throw new Error('Empty download')
  if (await saveFile(data.filename, music.data, writer) === 'skipped') {
    item.notice = '同名文件已存在，已跳过'
    return
  }

  if (settings.lyric) {
    try {
      signal.throwIfAborted()
      const blob = await lyricBlob(item.id, settings.tlyric, signal)
      signal.throwIfAborted()
      if (!blob) item.notice = '音频已保存，暂无歌词'
      else if (await saveFile(lyricFileName(data.filename), blob, writer) === 'skipped') {
        item.notice = '音频已保存，保留已有歌词'
      }
    } catch {
      item.notice = '音频已保存，歌词下载失败'
    }
  }
}
