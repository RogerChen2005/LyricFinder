import type { Response } from '@neteasecloudmusicapienhanced/api'
import { ApiError } from '../session'

export interface Account {
  userId: number
  cookie: string
}

export function upstreamError(code?: unknown) {
  switch (code) {
    case 301:
    case 401: return new ApiError(401, '请重新登录个人账号')
    case 403: return new ApiError(403, '没有权限执行此操作')
    case 404: return new ApiError(404, '未找到此内容')
    case 409:
    case 512: return new ApiError(409, '内容已更改，请刷新后重试')
    case 429: return new ApiError(429, '操作频繁，请稍后重试')
    default: return new ApiError(502, '网易云音乐未能完成请求，请稍后重试')
  }
}

// The SDK sometimes resolves failed calls with status 200. playlist_tracks can
// also wrap the entire upstream response under body, including its cookies.
export async function checked(call: Promise<Response>) {
  const result = await call.catch((err: unknown) => {
    const failure = err as Partial<Response> | null
    throw upstreamError(failure?.body?.code ?? failure?.status)
  })
  if (result?.status !== 200 || !result.body) throw upstreamError(result?.body?.code ?? result?.status)
  const body = result.body
  if (body.code !== undefined && body.code !== 200) throw upstreamError(body.code)
  if ('body' in body) {
    const nested = body.body as { code?: number } | null
    if (body.status !== 200 || nested?.code !== 200) throw upstreamError(nested?.code)
  } else if (body.code !== 200) {
    throw upstreamError()
  }
  return body
}
