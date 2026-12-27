import { expect, test, type Page } from '@playwright/test'
import type { SongRef, UserInfo } from '../../shared/contracts'

const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const profile: UserInfo = {
  userid: 9, nickname: '测试账户', avatarUrl: pixel, backgroundUrl: pixel,
  status: 0, isvip: false, signature: '测试签名',
}
const song = (title: string, id: number): SongRef => ({
  id, title, artists: [{ id: 8, name: '测试歌手' }], album: { id: 7, name: '测试专辑' },
})

async function offline(page: Page, baseURL: string, loggedIn = false) {
  const calls: { path: string; body: Record<string, unknown> }[] = []
  const codes = [800, 802, 803]
  await page.addInitScript(() => {
    localStorage.setItem('changelog_version', 'v0.3.0')
    localStorage.setItem('cookie', 'legacy-placeholder')
  })
  await page.route('**/*', route => {
    const request = route.request()
    const { origin, pathname: path } = new URL(request.url())
    if (origin !== new URL(baseURL).origin) return route.abort()
    if (!path.startsWith('/api/')) return route.continue()
    if (path === '/api/auth/session') {
      return route.fulfill({ json: { profile: loggedIn ? profile : null, serverConfigured: true } })
    }
    const body = request.postDataJSON()
    calls.push({ path, body })
    switch (path) {
      case '/api/auth/qr': return route.fulfill({ json: { qrimg: pixel } })
      case '/api/auth/qr/check': {
        const code = codes.shift()
        if (code === 803) loggedIn = true
        return route.fulfill({ json: loggedIn ? { code, profile } : { code } })
      }
      case '/api/auth/logout':
        loggedIn = false
        return route.fulfill({ json: { ok: true } })
      case '/api/playlist': return route.fulfill({ json: { list: [] } })
      case '/api/likes': return route.fulfill({ json: { ids: [] } })
      case '/api/discover': return route.fulfill({ json: { sections: [] } })
      case '/api/discover/daily': return route.fulfill({ json: { songs: [song('每日测试曲目', 1)] } })
      case '/api/discover/recent': return route.fulfill({ json: { songs: [song('最近测试曲目', 2)] } })
      case '/api/search': return route.fulfill({ json: { songs: [], artists: [], lists: [], albums: [] } })
      case '/api/search/artist': {
        const artist = body.offset ? { id: 22, name: '歌手乙' } : { id: 11, name: '歌手甲' }
        return route.fulfill({ json: { artists: [{ ...artist, img: pixel }], count: 31 } })
      }
      case '/api/artist/info':
        return route.fulfill({ json: { info: { id: body.id, name: '详情歌手 ' + body.id, pic: pixel }, songs: [] } })
      case '/api/artist/album': return route.fulfill({ json: { albums: [], count: 0 } })
      default: return route.abort()
    }
  })
  return calls
}

test('refresh an expired QR code, confirm sign-in, restore the session and log out', async ({ page, baseURL }) => {
  const calls = await offline(page, baseURL!)
  await page.goto('/#/login')
  await expect(page.getByAltText('网易云音乐登录二维码')).toBeVisible()
  await page.getByRole('button', { name: '刷新二维码' }).click()
  await expect(page.getByText('已扫码，请在手机上确认')).toBeVisible()
  await expect(page).toHaveURL(/#\/list$/)
  await expect(page.getByRole('button', { name: '新建歌单' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('cookie'))).toBeNull()
  await page.reload()
  await page.getByRole('link', { name: '测试账户' }).click()
  await expect(page.getByText('测试签名')).toBeVisible()
  await page.getByRole('button', { name: '退出登录' }).click()
  await page.getByRole('button', { name: '退出', exact: true }).click()
  await expect(page.getByRole('heading', { name: '访客模式' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: '访客模式' })).toBeVisible()
  expect(calls.filter(call => call.path.startsWith('/api/auth/')).map(call => call.path)).toEqual([
    '/api/auth/qr', '/api/auth/qr/check', '/api/auth/qr', '/api/auth/qr/check', '/api/auth/qr/check', '/api/auth/logout',
  ])
  for (const call of calls) expect(call.body).toEqual({})
})

function category(page: Page, name: string) {
  const options = { name, exact: true }
  return page.getByRole('tab', options).or(page.getByRole('button', options))
}

test('personal feeds follow the selected category and replace previously shown songs', async ({ page, baseURL }) => {
  const calls = await offline(page, baseURL!, true)
  await page.goto('/#/')
  await category(page, '每日推荐').click()
  await expect(page.getByText('每日测试曲目')).toBeVisible()
  await category(page, '最近播放').click()
  await expect(page.getByText('最近测试曲目')).toBeVisible()
  await expect(page.getByText('每日测试曲目')).toHaveCount(0)
  expect(calls.filter(call => call.path.startsWith('/api/discover/'))).toEqual([
    { path: '/api/discover/daily', body: {} }, { path: '/api/discover/recent', body: {} },
  ])
})

test('a configured catalog does not fetch a guest’s personal feeds', async ({ page, baseURL }) => {
  const calls = await offline(page, baseURL!)
  await page.goto('/#/')
  for (const name of ['每日推荐', '最近播放']) {
    await category(page, name).click()
    await expect(page.getByRole('button', { name: '扫码登录' })).toBeVisible()
  }
  expect(calls.filter(call => call.path.startsWith('/api/discover/'))).toEqual([])
})

test('artist pagination preserves R&B and artist links open the intended detail page', async ({ page, baseURL }) => {
  const calls = await offline(page, baseURL!)
  await page.goto('/#/')
  const search = page.getByPlaceholder(/搜索/)
  await search.fill('R&B')
  await search.press('Enter')
  await page.getByRole('link', { name: '歌手', exact: true }).click()
  await expect(page.getByText('歌手甲')).toBeVisible()
  await page.locator('.el-pager').getByText('2', { exact: true }).click()
  await expect(page.getByText('歌手乙')).toBeVisible()
  await expect(search).toHaveValue('R&B')
  expect(calls.filter(call => call.path.startsWith('/api/search'))).toEqual([
    { path: '/api/search', body: { key: 'R&B', offset: 0 } },
    { path: '/api/search/artist', body: { key: 'R&B', offset: 0 } },
    { path: '/api/search/artist', body: { key: 'R&B', offset: 30 } },
  ])
  await page.getByRole('link', { name: '歌手乙' }).click()
  await expect(page.getByText('详情歌手 22')).toBeVisible()
  await search.fill('https://music.163.com/#/artist?id=33&from=share')
  await search.press('Enter')
  await expect(page.getByText('详情歌手 33')).toBeVisible()
  await expect(page).toHaveURL(/#\/artist\?id=33$/)
})
