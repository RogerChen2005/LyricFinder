import { test, expect, type Page } from '@playwright/test'
import type { LibraryItem, SongRef } from '../../shared/contracts'

const song = (id: number): SongRef => ({
  id, title: '测试曲目 ' + id, artists: [{ id: 1, name: '测试歌手' }], album: { id: 2, name: '测试专辑' },
})

async function library(page: Page, baseURL: string, loggedIn = true) {
  const items: LibraryItem[] = [
    { id: 4, list_name: '内置列表', owned: true, subscribed: false, special: true, img_url: '', count: 0 },
    { id: 5, list_name: '夜间', owned: true, subscribed: false, special: false, img_url: '', count: 30 },
    { id: 6, list_name: '朋友的歌单', owned: false, subscribed: true, special: false, img_url: '', count: 0 },
  ]
  const tracks = Array.from({ length: 30 }, (_, i) => song(i + 1))
  const writes: object[] = []
  await page.addInitScript(() => localStorage.setItem('changelog_version', 'v0.3.0'))
  await page.route('**/*', async route => {
    const request = route.request()
    const { origin, pathname } = new URL(request.url())
    if (origin !== new URL(baseURL).origin) return route.abort()
    if (!pathname.startsWith('/api/')) return route.continue()
    if (pathname === '/api/auth/session') {
      return route.fulfill({ json: { profile: loggedIn ? { userid: 9, nickname: 'mock' } : null, serverConfigured: true } })
    }
    if (pathname === '/api/search/song') return route.fulfill({ json: { songs: [song(31)], count: 1 } })
    const data = request.postDataJSON()
    const item = items.find(row => row.id === data.id)
    switch (pathname) {
      case '/api/song/url': return route.fulfill({ json: { url: null } })
      case '/api/song/detail': return route.fulfill({ json: song(data.id) })
      case '/api/song/lyric': return route.fulfill({ json: { lyric: '[00:00.00]测试 ' + data.id } })
      case '/api/likes':
        expect(loggedIn).toBe(true)
        expect(data).toEqual({})
        return route.fulfill({ json: { ids: [31] } })
      case '/api/likes/set':
        expect(loggedIn).toBe(true)
        writes.push(data)
        return route.fulfill({ json: data })
      case '/api/playlist':
        expect(data).toEqual({})
        return route.fulfill({ json: { list: items.filter(row => row.owned || row.subscribed) } })
      case '/api/playlist/detail':
        return route.fulfill({ json: { ...item, name: item!.list_name, creator: 'mock', description: '', cover_img: '' } })
      case '/api/playlist/song':
        return route.fulfill({ json: { songs: tracks.slice(data.offset, data.offset + 30) } })
      case '/api/playlist/create':
        items.push({ ...items[1], id: 7, list_name: data.name, count: 0 })
        writes.push(data)
        return route.fulfill({ json: { id: 7 } })
      case '/api/playlist/rename':
        item!.list_name = data.name
        break
      case '/api/playlist/delete':
        items.splice(items.indexOf(item!), 1)
        break
      case '/api/playlist/subscribe':
        item!.subscribed = data.subscribed
        break
      case '/api/playlist/track':
        if (data.op === 'add') tracks.push(song(data.songId))
        else tracks.splice(tracks.findIndex(row => row.id === data.songId), 1)
        item!.count = tracks.length
        break
      default:
        return route.abort()
    }
    writes.push(data)
    return route.fulfill({ json: { ok: true } })
  })
  await page.goto('/#/list')
  // The first lazy route may still be resolving after the document load event.
  await expect(page.getByRole('heading', { name: '我的歌单' })).toBeVisible()
  return writes
}

test('create, rename, cancel deletion and confirm deletion', async ({ page, baseURL }) => {
  const writes = await library(page, baseURL!)
  await page.getByRole('button', { name: '新建歌单' }).click()
  await expect(page.getByRole('radio', { name: '私密' })).toBeChecked()
  await page.getByPlaceholder('输入歌单名称').fill('  测试新建  ')
  await page.getByRole('button', { name: '创建', exact: true }).click()
  await expect(page.getByRole('heading', { name: '测试新建' })).toBeVisible()
  await page.getByRole('button', { name: '重命名' }).click()
  await page.getByPlaceholder('输入歌单名称').fill('测试更新')
  await page.getByRole('button', { name: '保存' }).click()
  await expect(page.getByRole('heading', { name: '测试更新' })).toBeVisible()
  await page.getByRole('button', { name: '删除歌单' }).click()
  await page.getByRole('button', { name: '取消', exact: true }).click()
  expect(writes).toEqual([{ name: '测试新建', privacy: 10 }, { id: 7, name: '测试更新' }])
  await page.getByRole('button', { name: '删除歌单' }).click()
  await page.getByRole('button', { name: '确认删除' }).click()
  await expect(page.getByRole('link', { name: /夜间/ })).toBeVisible()
  await expect(page.getByText('测试更新')).toHaveCount(0)
  expect(writes.at(-1)).toEqual({ id: 7 })
})

test('add from search, then remove the only song on the second page', async ({ page, baseURL }) => {
  const writes = await library(page, baseURL!)
  await page.goto('/#/search/song?key=test')
  await page.getByRole('button', { name: '添加到歌单' }).click()
  const dialog = page.getByRole('dialog', { name: '添加到歌单' })
  await expect(dialog.getByText('内置列表')).toHaveCount(0)
  await expect(dialog.getByText('朋友的歌单')).toHaveCount(0)
  await dialog.getByRole('button', { name: /夜间/ }).click()
  await expect(dialog).toBeHidden()
  await page.goto('/#/list')
  await page.getByRole('link', { name: /夜间.*31/ }).click()
  await page.locator('.el-pager').getByText('2', { exact: true }).click()
  await expect(page.getByText('测试曲目 31')).toBeVisible()
  await page.getByRole('button', { name: '移除', exact: true }).click()
  await page.getByRole('button', { name: '确认移除' }).click()
  await expect(page.getByText('测试曲目 1', { exact: true })).toBeVisible()
  await expect(page.getByText('测试曲目 31')).toHaveCount(0)
  expect(writes).toEqual([{ id: 5, songId: 31, op: 'add' }, { id: 5, songId: 31, op: 'remove' }])
})

test('built-in and collected playlists cannot be edited', async ({ page, baseURL }) => {
  const writes = await library(page, baseURL!)
  await page.getByRole('link', { name: /内置列表/ }).click()
  await expect(page.getByText('内置歌单 · 只读')).toBeVisible()
  await expect(page.getByRole('button', { name: '重命名' })).toHaveCount(0)
  await page.goto('/#/list')
  await page.getByRole('tab', { name: /我收藏的/ }).click()
  await page.getByRole('link', { name: /朋友的歌单/ }).click()
  await expect(page.getByRole('button', { name: '删除歌单' })).toHaveCount(0)
  await page.getByRole('button', { name: '取消收藏' }).click()
  await page.getByRole('button', { name: '收藏歌单' }).click()
  await expect(page.getByRole('button', { name: '取消收藏' })).toBeVisible()
  expect(writes).toEqual([{ id: 6, subscribed: false }, { id: 6, subscribed: true }])
})

test('catalog access alone does not enable personal playlists', async ({ page, baseURL }) => {
  await library(page, baseURL!, false)
  await expect(page.getByRole('button', { name: '前往登录' })).toBeVisible()
  await expect(page.getByRole('button', { name: '新建歌单' })).toHaveCount(0)
  await page.goto('/#/search/song?key=test')
  await expect(page.getByText('测试曲目 31')).toBeVisible()
  await expect(page.getByRole('button', { name: /喜欢/ })).toHaveCount(0)
})

test('likes are loaded from the personal account and can be toggled in search', async ({ page, baseURL }) => {
  const writes = await library(page, baseURL!)
  await page.goto('/#/search/song?key=test')
  const unlike = page.getByRole('button', { name: '取消喜欢', exact: true })
  const like = page.getByRole('button', { name: '喜欢', exact: true })
  await expect(unlike).toHaveAttribute('aria-pressed', 'true')
  await unlike.click()
  await expect(like).toHaveAttribute('aria-pressed', 'false')
  await like.click()
  await expect(unlike).toBeEnabled()
  expect(writes).toEqual([{ id: 31, liked: false }, { id: 31, liked: true }])
})

test('narrow layouts keep track actions above the player and the bottom navigation', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  const writes = await library(page, baseURL!)
  await page.getByRole('link', { name: /夜间/ }).click()
  await page.getByRole('button', { name: '展开播放器' }).click()
  await expect(page.locator('#player')).toBeVisible()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect(page.locator('#sidebar')).toHaveCSS('position', 'fixed')
  await expect(page.locator('#sidebar')).toHaveCSS('backdrop-filter', /blur/)
  const last = page.getByRole('button', { name: '更多操作 测试曲目 30' })
  await last.scrollIntoViewIfNeeded()
  expect(await last.evaluate(el => el.getBoundingClientRect().bottom <=
    document.querySelector('#player')!.getBoundingClientRect().top)).toBe(true)
  await last.click()
  await page.getByRole('button', { name: '移除', exact: true }).click()
  await page.getByRole('button', { name: '确认移除' }).click()
  await expect(last).toHaveCount(0)
  expect(writes).toEqual([{ id: 5, songId: 30, op: 'remove' }])
  await page.getByRole('button', { name: '更多操作 测试曲目 1', exact: true }).click()
  await page.getByRole('button', { name: '下载', exact: true }).click()
  await page.getByRole('link', { name: '下载' }).click()
  await expect(page.getByText('测试曲目 1', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '移除 测试曲目 1', exact: true }).click()
  await expect(page.getByText('暂无待下载任务')).toBeVisible()
  expect(await page.locator('#main').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
})

test('reduced transparency replaces glass with opaque controls', async ({ page, baseURL }) => {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setEmulatedMedia', { features: [
    { name: 'prefers-reduced-transparency', value: 'reduce' },
  ] })
  await library(page, baseURL!)
  for (const selector of ['#sidebar', '#search-box', '#player']) {
    await expect(page.locator(selector)).toHaveCSS('backdrop-filter', 'none')
    await expect(page.locator(selector)).toHaveCSS('background-color', /^rgb\(/)
  }
})

test('mobile playback queue and synchronized lyric view work without a media source', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await library(page, baseURL!)
  await page.getByRole('link', { name: /夜间/ }).click()
  await page.getByRole('button', { name: '播放全部' }).click()
  const player = page.locator('#player')
  await expect(player.getByText('测试曲目 1', { exact: true })).toBeVisible()
  await player.getByRole('button', { name: '下一首' }).click()
  await player.getByRole('button', { name: '打开歌词' }).click()
  await expect(page.locator('#lyrics .current-lyric')).toHaveText('测试 2')
  await page.getByRole('button', { name: '关闭歌词' }).click()
  await player.getByRole('button', { name: '播放队列' }).click()
  const drawer = page.locator('#drawer')
  await drawer.getByRole('button', { name: '移除 测试曲目 2', exact: true }).click()
  await expect(drawer.getByRole('button', { name: '播放 测试曲目 3', exact: true })).toHaveAttribute('aria-current', 'true')
  await page.getByRole('button', { name: '关闭播放列表' }).click()
  await expect(player.getByText('测试曲目 3', { exact: true })).toBeVisible()
})
