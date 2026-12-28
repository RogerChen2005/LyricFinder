import { parseBlob, selectCover } from 'music-metadata'

const MiB = 1024 * 1024
export const audioExtensions = '.mp3,.flac,.m4a,.wav,.ogg,.opus'

export async function readTrack(file: File) {
  const dot = file.name.lastIndexOf('.')
  const ext = file.name.slice(dot)
  if (dot < 0 || !audioExtensions.split(',').includes(ext.toLowerCase())) {
    throw new Error('请选择 MP3、FLAC、M4A、WAV、OGG 或 Opus 文件')
  }
  if (file.size > 256 * MiB) throw new Error('音频超过 256 MB，请选择较小的文件')
  const { common, format } = await parseBlob(file).catch(() => { throw new Error('无法读取音频，请检查文件格式') })
  if (!format.codec && !format.sampleRate) throw new Error('没有找到音频轨道')
  const picture = selectCover(common.picture)
  const artwork = picture && /^image\/(png|jpe?g|webp|gif)$/i.test(picture.format)
    ? new Blob([new Uint8Array(picture.data)], { type: picture.format }) : undefined
  const name = file.name.slice(0, dot)
  return {
    file, artwork, title: common.title || name, artist: common.artist || '', album: common.album || '',
    outputName: name + ' (封面)' + ext,
  }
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
  return new Promise<Blob>((resolve, reject) => {
    cancel = () => reject(signal.reason)
    signal.throwIfAborted()
    signal.addEventListener('abort', cancel)
    worker.onmessage = ({ data }) => data instanceof Blob ? resolve(data) : reject(failed)
    worker.onerror = worker.onmessageerror = () => reject(failed)
    worker.postMessage({ audio, image })
  }).finally(() => {
    signal.removeEventListener('abort', cancel)
    worker.terminate()
  })
}
