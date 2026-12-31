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
  await expect(page.getByRole('button', { name: /展开播放器|收起播放器/ })).toHaveCount(0)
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
  await expect(page.getByRole('dialog', { name: '播放列表' })).toHaveCSS('backdrop-filter', /blur/)
  await drawer.getByRole('button', { name: '移除 测试曲目 2', exact: true }).click()
  await expect(drawer.getByRole('button', { name: '播放 测试曲目 3', exact: true })).toHaveAttribute('aria-current', 'true')
  await page.getByRole('button', { name: '关闭播放列表' }).click()
  await expect(player.getByText('测试曲目 3', { exact: true })).toBeVisible()
})

test('the floating player and the background setting persist across page navigation', async ({ page, baseURL }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await library(page, baseURL!)
  const player = page.locator('#player')
  await expect(player).toBeVisible()
  await expect(player).toHaveCSS('position', 'fixed')
  expect(await page.locator('#main').evaluate(el => el.getBoundingClientRect().bottom)).toBeCloseTo(page.viewportSize()!.height, 0)
  await expect(page.locator('#main')).toHaveCSS('box-shadow', 'none')
  await expect(page.locator('#main')).toHaveCSS('border-radius', '0px')
  const background = () => page.locator('body').evaluate(el => getComputedStyle(el).backgroundImage)
  const graphite = await background()
  expect(graphite).toContain('linear-gradient')
  expect(graphite).not.toContain('radial-gradient')
  await page.getByRole('link', { name: '工具' }).click()
  await page.getByRole('button', { name: '深海' }).click()
  const blue = await background()
  expect(blue).not.toEqual(graphite)
  await page.reload()
  await expect(page.getByRole('button', { name: '深海' })).toHaveAttribute('aria-pressed', 'true')
  expect(await background()).toEqual(blue)
  await page.getByLabel('自定义背景颜色').fill('#125a42')
  expect(await background()).not.toEqual(blue)
  await page.getByRole('button', { name: '跟随系统' }).click()
  await expect(page.locator('html')).not.toHaveClass(/dark/)
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect(player).toBeVisible()
  await expect(player.locator('svg.lucide')).not.toHaveCount(0)
  expect(await page.evaluate(async () => {
    const fonts = await document.fonts.load('500 16px "Noto Sans SC Variable"', '播放')
    return fonts.length
  })).toBeGreaterThan(0)
})

test('queue slides in horizontally, supports keyboard dismissal, reordering and clearing', async ({ page, baseURL }) => {
  await library(page, baseURL!)
  await page.getByRole('link', { name: /夜间/ }).click()
  await page.getByRole('button', { name: '播放全部' }).click()
  const trigger = page.getByRole('button', { name: '播放队列' })
  const sheet = page.getByRole('dialog', { name: '播放列表' })
  await trigger.click()
  await expect(sheet).toBeVisible()
  await expect(sheet).toHaveCSS('transform', 'none')
  expect(await sheet.evaluate(el => el.getBoundingClientRect().right)).toBe(page.viewportSize()!.width)
  await sheet.getByRole('button', { name: '下一首播放 测试曲目 5', exact: true }).click()
  await expect(sheet.locator('li').nth(1)).toContainText('测试曲目 5')
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await page.getByRole('button', { name: '下一首', exact: true }).click()
  await expect(page.locator('#player .title')).toHaveText('测试曲目 5')
  await trigger.click()
  await sheet.getByRole('button', { name: '清空播放列表' }).click()
  await sheet.getByRole('button', { name: '取消', exact: true }).click()
  await expect(sheet.locator('li')).toHaveCount(30)
  await sheet.getByRole('button', { name: '清空播放列表' }).click()
  await sheet.getByRole('button', { name: '清空', exact: true }).click()
  await expect(sheet).toContainText('播放列表为空')
  await page.mouse.click(20, 30)
  await expect(sheet).toHaveCount(0)
  await expect(page.locator('#player')).toContainText('未播放歌曲')
})

async function mockPlayback(page: Page) {
  // A silent ten-second mono fixture keeps playback completely offline.
  const audio = Buffer.alloc(80044, 128)
  audio.write('RIFF', 0)
  audio.writeUInt32LE(audio.length - 8, 4)
  audio.write('WAVEfmt ', 8)
  audio.writeUInt32LE(16, 16)
  audio.writeUInt16LE(1, 20)
  audio.writeUInt16LE(1, 22)
  audio.writeUInt32LE(8000, 24)
  audio.writeUInt32LE(8000, 28)
  audio.writeUInt16LE(1, 32)
  audio.writeUInt16LE(8, 34)
  audio.write('data', 36)
  audio.writeUInt32LE(audio.length - 44, 40)
  const url = 'data:audio/wav;base64,' + audio.toString('base64')
  await page.route('**/api/song/url', route => route.fulfill({ json: { url } }))
  const cover = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="teal"/></svg>')
  await page.route('**/api/song/detail', route => route.fulfill({ json: { album: { cover } } }))
  const lines = Array.from({ length: 20 }, (_, i) => '[00:' + String(i).padStart(2, '0') + ']测试行 ' + i)
  await page.route('**/api/song/lyric', route => route.fulfill({ json: { lyric: lines.join('\n') } }))
  return cover
}

async function loadPausedTrack(page: Page) {
  await page.getByRole('link', { name: /夜间/ }).click()
  await page.getByRole('button', { name: '播放全部' }).click()
  const player = page.locator('#player')
  await player.getByRole('button', { name: '暂停', exact: true }).click()
  return player
}

test('seeking is shared between the floating bar and the lyrics view', async ({ page, baseURL }) => {
  await library(page, baseURL!)
  const cover = await mockPlayback(page)
  const player = await loadPausedTrack(page)
  const bar = player.getByRole('slider', { name: '播放进度' })
  // Fractional audio timestamps must not shift the range's step base.
  await expect(bar).toHaveAttribute('min', '0')
  await expect(bar).toHaveAttribute('max', '10')
  await bar.fill('4')
  await expect(bar).toHaveCSS('--progress', '40%')
  await expect.poll(() => page.locator('audio').evaluate(el => (el as HTMLAudioElement).currentTime)).toBeCloseTo(4, 1)
  await player.getByRole('button', { name: '打开歌词' }).click()
  const full = page.getByRole('dialog', { name: '正在播放' })
  const expanded = full.getByRole('slider', { name: '播放进度' })
  await expect(expanded).toHaveValue('4')
  const backdrop = full.locator('.cover-background img')
  await expect(backdrop).toHaveAttribute('src', cover)
  await expect(backdrop).toHaveCSS('filter', /blur\(36px\)/)
  const lyrics = full.locator('#lyrics')
  const active = lyrics.locator('.current-lyric')
  await expect(active).toHaveText('测试行 4')
  await expect(active).toHaveCSS('filter', 'none')
  await expect(active).toHaveCSS('font-weight', '700')
  const initialScroll = await lyrics.evaluate(el => el.scrollTop)
  await expanded.fill('7.5')
  await expect(active).toHaveText('测试行 7')
  await expect(lyrics.locator('.lyric').nth(4)).toHaveCSS('filter', 'blur(3px)')
  await expect(lyrics.locator('.lyric').nth(4)).toHaveCSS('transform', /^matrix\(0\.8,/)
  await expect.poll(() => lyrics.evaluate(el => el.scrollTop)).toBeGreaterThan(initialScroll)
  await expect(expanded).toHaveCSS('--progress', '75%')
  await page.setViewportSize({ width: 390, height: 844 })
  const views = full.getByRole('group', { name: '播放页视图' })
  await expect(views.getByRole('button', { name: '歌词' })).toHaveAttribute('aria-pressed', 'true')
  const controls = full.locator('.controls')
  const before = await controls.boundingBox()
  expect(await lyrics.evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThan(before!.y)
  await views.getByRole('button', { name: '专辑' }).click()
  await expect(full.getByAltText('专辑封面')).toHaveAttribute('src', cover)
  await expect(lyrics).toBeHidden()
  expect((await controls.boundingBox())!.y).toBeCloseTo(before!.y, 0)
  await expect(expanded).toHaveValue('7.5')
  await views.getByRole('button', { name: '歌词' }).click()
  await expect(active).toBeInViewport()
  await expect(active).toHaveText('测试行 7')
  await full.getByRole('button', { name: '播放队列' }).click()
  await page.keyboard.press('Escape')
  await expect(page.locator('#drawer')).toHaveCount(0)
  await expect(full).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(full).toHaveCount(0)
  await expect(bar).toHaveValue('7.5')
})

test.describe('mobile playback gestures', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })

  test('swipes switch views and remember the last choice without interfering with scrolling or seeking', async ({ page, baseURL }) => {
    const cdp = await page.context().newCDPSession(page)
    async function swipe(x: number, y: number, dx: number, dy: number, holdMs = 0) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      for (let i = 1; i <= 5; i++) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove', touchPoints: [{ x: x + dx * i / 5, y: y + dy * i / 5 }],
        })
      }
      if (holdMs) await page.waitForTimeout(holdMs)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }

    const full = page.getByRole('dialog', { name: '正在播放' })
    const lyrics = full.locator('#lyrics')
    const bar = full.getByRole('slider', { name: '播放进度' })
    const album = full.getByRole('button', { name: '专辑', exact: true })
    await library(page, baseURL!)
    await mockPlayback(page)
    async function openPlayer() {
      const player = await loadPausedTrack(page)
      await player.getByRole('button', { name: '打开歌词' }).tap()
      await expect(full).toHaveCSS('transform', 'none')
      await expect(bar).toHaveAttribute('max', '10')
    }

    await openPlayer()
    await bar.fill('4')
    const line = lyrics.locator('.lyric').nth(5)
    await expect(line).toBeInViewport()
    await swipe(200, 250, -26, 2)
    await expect(lyrics).toBeVisible()
    const box = (await line.boundingBox())!
    await swipe(box.x + box.width * .7, box.y + box.height / 2, -65, 4)
    await expect(album).toHaveAttribute('aria-pressed', 'true')
    await expect(full.getByAltText('专辑封面')).toBeVisible()
    await expect(bar).toHaveValue('4')
    await expect(full.getByRole('button', { name: '播放', exact: true })).toBeVisible()

    // A new document picks up the last swipe. Returning to lyrics restores the current line.
    await page.goto('/#/list')
    await page.reload()
    await openPlayer()
    await expect(album).toHaveAttribute('aria-pressed', 'true')
    await bar.fill('4')
    await swipe(130, 250, 140, -5)
    await expect(lyrics.locator('.current-lyric')).toHaveText('测试行 4')
    await expect(lyrics.locator('.current-lyric')).toBeInViewport()
    expect(await page.evaluate(() => localStorage.getItem('lyricfinder.mobilePlayerView'))).toBe('lyrics')

    const track = (await bar.boundingBox())!
    await swipe(track.x + track.width * .4, track.y + track.height / 2, -90, 0)
    await expect.poll(() => bar.inputValue().then(Number)).toBeLessThan(3)
    await expect(lyrics).toBeVisible()
    await lyrics.locator('.lyric').nth(4).tap()
    await expect(full.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
    await full.getByRole('button', { name: '暂停', exact: true }).tap()
    await expect(lyrics.locator('.current-lyric')).toHaveText('测试行 4')
    const scrollTop = () => lyrics.evaluate(el => el.scrollTop)
    let previous = await scrollTop()
    const initial = previous
    // Hold the finger still before lifting. A fling can consume the next tap even at a stable scrollTop.
    await swipe(230, 350, -65, -175, 200)
    await expect.poll(async () => {
      const current = await scrollTop()
      const settled = current > initial && current === previous
      previous = current
      return settled
    }).toBe(true)
    await expect(lyrics).toBeVisible()
    await album.tap()
    await expect(lyrics).toBeHidden()
    await page.goto('/#/list')
    await page.reload()
    await openPlayer()
    await expect(album).toHaveAttribute('aria-pressed', 'true')
    await page.setViewportSize({ width: 1280, height: 800 })
    await expect(lyrics).toBeVisible()
    await expect(full.locator('.full-art')).toBeVisible()
  })
})
