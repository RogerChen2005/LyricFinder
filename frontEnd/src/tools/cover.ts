import { parseBlob, selectCover } from 'music-metadata'
import type { SearchAlbum } from '../../../shared/contracts'
import api from '@/utils/request'
import { coverExtensions } from '@/services/files'

const MiB = 1024 * 1024
export const audioExtensions = coverExtensions

export async function readTrack(file: File, preview = true) {
  const dot = file.name.lastIndexOf('.')
  const ext = file.name.slice(dot)
  if (dot < 0 || !audioExtensions.split(',').includes(ext.toLowerCase())) {
    throw new Error('请选择 MP3、FLAC、M4A、WAV、OGG 或 Opus 文件')
  }
  if (file.size > 256 * MiB) throw new Error('音频超过 256 MB，请选择较小的文件')
  const { common, format } = await parseBlob(file).catch(() => { throw new Error('无法读取音频，请检查文件格式') })
  if (!format.codec && !format.sampleRate) throw new Error('没有找到音频轨道')
  const picture = preview ? selectCover(common.picture) : null
  const artwork = picture && /^image\/(png|jpe?g|webp|gif)$/i.test(picture.format)
    ? new Blob([new Uint8Array(picture.data)], { type: picture.format }) : undefined
  const name = file.name.slice(0, dot)
  return {
    file, artwork, title: common.title || name, artist: common.artist || '', album: common.album || '',
    albumArtist: common.albumartist || common.artist || '', hasCover: !!common.picture?.length,
    outputName: name + ' (封面)' + ext,
  }
}

export async function searchAlbums(key: string, signal: AbortSignal) {
  const { data } = await api.post<{ albums: SearchAlbum[] }>('/api/search/album', { key: key.slice(0, 200) }, { signal })
  return data.albums
}

export function thumbnail(src: string, size = 112) {
  if (!/^https?:\/\/[\w.-]+\.music\.(126\.net|163\.com)\//i.test(src)) return
  const url = new URL(src)
  url.protocol = 'https:'
  url.searchParams.set('param', size + 'y' + size)
  return url.href
}

export async function albumArtwork(album: SearchAlbum, signal: AbortSignal) {
  const { data } = await api.post<Blob>('/api/album/cover', { id: album.id }, { responseType: 'blob', signal, timeout: 25000 })
    .catch(() => { throw new Error('获取封面失败，请尝试其他专辑') })
  return { ...await readArtwork(data, album.name), id: album.id }
}

export async function readArtwork(input: Blob, name: string) {
  if (input.size > 8 * MiB) throw new Error('图片超过 8 MB，请选择较小的图片')
  const header = new Uint8Array(await input.slice(0, 8).arrayBuffer())
  const matches = (bytes: number[]) => bytes.every((b, i) => header[i] === b)
  const type = matches([255, 216, 255]) ? 'image/jpeg'
    : matches([137, 80, 78, 71, 13, 10, 26, 10]) ? 'image/png' : ''
  if (!type) throw new Error('请选择 JPG 或 PNG 图片')
  const blob = input.slice(0, input.size, type)
  const bitmap = await createImageBitmap(blob).catch(() => { throw new Error('图片损坏或无法读取') })
  const { width, height } = bitmap
  bitmap.close()
  return { name, blob, width, height }
}

export function writeArtwork(audio: File, image: Blob, signal: AbortSignal): Promise<Blob> {
  const worker = new Worker(new URL('./cover.worker.ts', import.meta.url), { type: 'module' })
  const failed = new Error('封面写入失败，请检查音频格式或尝试较小的文件')
  let cancel: () => void
  let timeout: number
  return new Promise<Blob>((resolve, reject) => {
    cancel = () => reject(signal.reason)
    signal.throwIfAborted()
    signal.addEventListener('abort', cancel)
    timeout = window.setTimeout(() => reject(new Error('封面写入超时，请重试')), 120000)
    worker.onmessage = ({ data }) => data instanceof Blob ? resolve(data) : reject(failed)
    worker.onerror = worker.onmessageerror = () => reject(failed)
    worker.postMessage({ audio, image })
  }).finally(() => {
    signal.removeEventListener('abort', cancel)
    clearTimeout(timeout)
    worker.terminate()
  })
}
