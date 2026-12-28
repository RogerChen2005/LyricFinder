import { login_qr_key, login_qr_create, login_qr_check, user_account } from '@neteasecloudmusicapienhanced/api'
import type { UserInfo } from '../types'
import { checked } from '../lib/personal'
import { ApiError } from '../session'

export async function requestQr() {
  const result = await login_qr_key({})
  const key = (result.body.data as { unikey?: string } | undefined)?.unikey
  if (!key) throw new ApiError(502, '无法生成登录码')
  // The SDK's web QR example includes a chainId in the scan URL.
  const options = { key, qrimg: true, platform: 'web' }
  const image = await login_qr_create(options)
  const qrimg = (image.body.data as { qrimg?: string } | undefined)?.qrimg
  if (!qrimg?.startsWith('data:image/png;base64,')) throw new ApiError(502, '无法生成二维码')
  return { key, qrimg }
}

export async function checkQr(key: string) {
  const { body } = await login_qr_check({ key })
  if (![800, 801, 802, 803].includes(body.code)) throw new ApiError(502, '登录服务不可用')
  return { code: body.code, cookie: body.cookie }
}

export async function fetchProfile(cookie: string): Promise<UserInfo> {
  const body = await checked(user_account({ cookie }))
  const { profile, account } = body as {
    profile?: { userId: number; nickname: string; avatarUrl: string; backgroundUrl: string; signature?: string }
    account?: { paidFee?: boolean; status?: number }
  }
  if (!profile || !Number.isSafeInteger(profile.userId) || profile.userId <= 0) {
    throw new ApiError(401, '登录已失效，请重新扫码')
  }
  return {
    userid: profile.userId,
    nickname: profile.nickname,
    avatarUrl: profile.avatarUrl,
    backgroundUrl: profile.backgroundUrl,
    signature: profile.signature ?? '',
    isvip: Boolean(account?.paidFee),
    status: account?.status ?? 0,
  }
}
