import axios from 'axios'
import { ApiError } from '../session'

export function mediaUrl(value: string) {
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port ||
      !/\.music\.(126\.net|163\.com)$/.test(url.hostname)) {
    throw new ApiError(502, '不支持的媒体来源')
  }
  url.protocol = 'https:'
  return url.href
}

// Fetch only artwork URLs returned by the SDK. Never pass user cookies to the CDN.
export async function fetchArtwork(url: string) {
  const { data } = await axios.get<Buffer>(mediaUrl(url), {
    responseType: 'arraybuffer', timeout: 8_000, maxRedirects: 0, maxContentLength: 8 * 1024 * 1024,
  })
  return data
}
