import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'

// Ten seconds of 8 kHz PCM silence with RIFF INFO tags, independent of the filename.
function silence(title: string, artist = 'Studio') {
  function chunk(name: string, data: Buffer) {
    const bytes = Buffer.alloc(8 + data.length + data.length % 2)
    bytes.write(name)
    bytes.writeUInt32LE(data.length, 4)
    data.copy(bytes, 8)
    return bytes
  }
  const format = Buffer.alloc(16)
  format.writeUInt16LE(1)
  format.writeUInt16LE(1, 2)
  format.writeUInt32LE(8000, 4)
  format.writeUInt32LE(16000, 8)
  format.writeUInt16LE(2, 12)
  format.writeUInt16LE(16, 14)
  const info = Buffer.concat([
    Buffer.from('INFO'), chunk('INAM', Buffer.from(title + '\0')),
    chunk('IART', Buffer.from(artist + '\0')), chunk('IPRD', Buffer.from('Field Notes\0')),
  ])
  return chunk('RIFF', Buffer.concat([
    Buffer.from('WAVE'), chunk('fmt ', format), chunk('LIST', info), chunk('data', Buffer.alloc(160000)),
  ]))
}

async function blockOnlineMusic(page: Page, baseURL: string) {
  const unexpected: string[] = []
  await page.route('**/*', route => {
    const req = route.request()
    const { origin, pathname } = new URL(req.url())
    if (origin === new URL(baseURL).origin && req.method() === 'GET') {
      if (pathname === '/api/auth/session') return route.fulfill({ json: { profile: null, serverConfigured: true } })
      if (!pathname.startsWith('/api/')) return route.continue()
    }
    unexpected.push(req.method() + ' ' + pathname)
    return route.abort()
  })
  return unexpected
}

async function importFolder(page: Page, cache?: 'corrupt' | 'foreign') {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', { value: async (options?: { mode?: string }) => {
      sessionStorage.setItem('pickerMode', options?.mode ?? 'read')
      sessionStorage.setItem('pickerCalls', String(Number(sessionStorage.getItem('pickerCalls')) + 1))
      return (await navigator.storage.getDirectory()).getDirectoryHandle(sessionStorage.getItem('fixtureRoot') || 'Recordings')
    } })
  })
  await page.goto('/#/local')
  await page.evaluate(async ({ a, b, cache }) => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('Recordings', { create: true })
    const sub = await root.getDirectoryHandle('Part 1', { create: true })
    async function save(dir: FileSystemDirectoryHandle, name: string, data: string | Blob) {
      const stream = await (await dir.getFileHandle(name, { create: true })).createWritable()
      await stream.write(data)
      await stream.close()
    }
    const wav = (encoded: string) => new Blob([Uint8Array.from(atob(encoded), c => c.charCodeAt(0))])
    await save(root, 'demo.wav', wav(a))
    await save(sub, 'demo.wav', wav(b))
    await save(sub, 'demo.lrc', '[00:00.00]第一条本地字幕\n[00:04.00]第二条本地字幕')
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 32
    await save(sub, 'cover.png', await new Promise<Blob>(resolve => canvas.toBlob(blob => resolve(blob!))))
    if (cache) {
      const dir = await root.getDirectoryHandle('.lf_cache', { create: true })
      if (cache === 'corrupt') await save(dir, 'lyricfinder.owner', 'LyricFinder:1:' + 'a'.repeat(32))
      await save(dir, 'index.json', '{incomplete')
      await save(dir, 'notes.txt', 'keep')
      await save(await dir.getDirectoryHandle('thumbs', { create: true }), 'other.jpg', 'unrelated')
    }
  }, { a: silence('First').toString('base64'), b: silence('Second', 'Recorder').toString('base64'), cache })

  await page.getByRole('button', { name: '添加文件夹', exact: true }).click()
  await expect(page).toHaveURL(/[?&]root=/)
  await expect(page.getByTestId('local-track')).toHaveCount(2)
  expect(await page.evaluate(() => sessionStorage.getItem('pickerMode'))).toBe('read')
}

async function recordings(page: Page) {
  const files = await page.evaluate(async () => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('Recordings')
    const result: Record<string, string> = {}
    async function visit(dir: FileSystemDirectoryHandle, prefix: string) {
      for await (const entry of dir.values()) {
        const path = prefix + entry.name
        if (entry.kind === 'directory') await visit(entry as FileSystemDirectoryHandle, path + '/')
        else {
          const file = await (entry as FileSystemFileHandle).getFile()
          result[path] = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(String(reader.result).split(',')[1])
            reader.onerror = () => reject(reader.error)
            reader.readAsDataURL(file)
          })
        }
      }
    }
    await visit(root, '')
    return result
  })
  return Object.fromEntries(Object.entries(files).map(([path, bytes]) => [path, Buffer.from(bytes, 'base64')]))
}

test('recovers interrupted favorite writes on reload without overwriting a newer tab', async ({ page, baseURL }) => {
  const unexpected = await blockOnlineMusic(page, baseURL!)
  await importFolder(page)
  const other = await page.context().newPage()
  const otherRequests = await blockOnlineMusic(other, baseURL!)
  await other.goto('/#/local')
  await expect(other.getByTestId('local-track')).toHaveCount(2)

  async function interrupt(tab: Page, title: string) {
    // Leave the database open request pending until navigation destroys the document.
    await tab.evaluate(() => {
      const open = indexedDB.open.bind(indexedDB)
      indexedDB.open = (name, version) => name === 'lyricfinder-local'
        ? new EventTarget() as IDBOpenDBRequest : open(name, version)
    })
    await tab.getByRole('button', { name: '收藏 ' + title, exact: true }).click()
    await tab.reload()
  }

  await interrupt(page, 'Second')
  await expect(page.getByRole('button', { name: '取消收藏 Second' })).toBeVisible()
  await interrupt(other, 'First')
  await expect(other.getByRole('button', { name: '取消收藏 Second' })).toBeVisible()
  await expect(other.getByRole('button', { name: '收藏 First', exact: true })).toBeVisible()
  expect([...unexpected, ...otherRequests]).toEqual([])
})

test('protects saved favorites from stale writes in another tab', async ({ page, baseURL }) => {
  await blockOnlineMusic(page, baseURL!)
  await importFolder(page)
  const other = await page.context().newPage()
  await blockOnlineMusic(other, baseURL!)
  await other.goto('/#/local')
  await expect(other.getByTestId('local-track')).toHaveCount(2)
  await page.getByRole('button', { name: '收藏 First', exact: true }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: '取消收藏 First' })).toBeVisible()
  await other.getByRole('button', { name: '收藏 Second', exact: true }).click()
  await expect(other.getByText(/另一标签页已更新/)).toBeVisible()
  await other.reload()
  await expect(other.getByRole('button', { name: '取消收藏 First' })).toBeVisible()
})

test('indexes read-only folders, restores handles, plays local lyrics, rescans and forgets without deleting', async ({ page, baseURL }) => {
  const unexpected = await blockOnlineMusic(page, baseURL!)
  await importFolder(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const tracks = page.getByTestId('local-track')
  const search = page.getByLabel('搜索本地音乐')
  await search.fill('recorder')
  await expect(tracks).toHaveCount(1)
  await expect(tracks).toContainText('Second')
  await tracks.getByRole('button', { name: '收藏 Second', exact: true }).click()
  await search.clear()
  await expect(tracks).toHaveCount(2)
  await page.reload()
  await expect(tracks).toHaveCount(2)
  await expect(tracks.getByRole('button', { name: '取消收藏 Second' })).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem('pickerCalls'))).toBe('1')

  await button('播放 Second').click()
  const player = page.locator('#player')
  await expect(page.locator('audio')).toHaveAttribute('src', /^blob:/)
  await player.getByRole('button', { name: '暂停', exact: true }).click()
  await expect(player.locator('#album-cover img')).toHaveAttribute('src', /^blob:/)
  await expect(player.getByRole('slider', { name: '播放进度' })).toHaveAttribute('max', '10')
  await player.getByRole('button', { name: '打开歌词' }).click()
  const full = page.getByRole('dialog', { name: '正在播放' })
  await expect(full.locator('.current-lyric')).toHaveText('第一条本地字幕')
  await full.getByRole('slider', { name: '播放进度' }).fill('5')
  await expect(full.locator('.current-lyric')).toHaveText('第二条本地字幕')
  await page.keyboard.press('Escape')
  await expect(full).toHaveCount(0)

  await page.evaluate(async encoded => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Recordings')
    await dir.removeEntry('demo.wav')
    const out = await (await dir.getFileHandle('added.wav', { create: true })).createWritable()
    await out.write(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)))
    await out.close()
  }, silence('Third').toString('base64'))
  await button('管理文件夹').click()
  await button('重新扫描 Recordings').click()
  await expect(tracks.filter({ hasText: 'Third' })).toHaveCount(1)
  await expect(tracks.filter({ hasText: 'First' })).toHaveCount(0)
  await expect(tracks).toHaveCount(2)
  await expect(player).toContainText('Second')
  await button('移除 Recordings').click()
  await button('确认移除').click()
  await expect(tracks).toHaveCount(0)
  await expect(player).toContainText('未播放歌曲')
  await page.reload()
  await expect(button('添加文件夹')).toBeVisible()
  await expect(tracks).toHaveCount(0)
  expect((await recordings(page))['Part 1/demo.wav'].equals(silence('Second', 'Recorder'))).toBe(true)
  expect(unexpected).toEqual([])
})

test('drops only missing selections when a rescan replaces a track without changing the count', async ({ page, baseURL }) => {
  const unexpected = await blockOnlineMusic(page, baseURL!)
  await importFolder(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('批量选择').click()
  await button('全选').click()
  await expect(page.getByText('已选 2 首', { exact: true })).toBeVisible()
  await page.evaluate(async encoded => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Recordings')
    await dir.removeEntry('demo.wav')
    const out = await (await dir.getFileHandle('replacement.wav', { create: true })).createWritable()
    await out.write(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)))
    await out.close()
  }, silence('Third').toString('base64'))
  await button('管理文件夹').click()
  await button('重新扫描 Recordings').click()
  await expect(page.getByTestId('local-track').filter({ hasText: 'Third' })).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(page.getByText('已选 1 首', { exact: true })).toBeVisible()
  await expect(page.getByLabel('选择 Second', { exact: true })).toBeChecked()
  await expect(page.getByLabel('选择 Third', { exact: true })).not.toBeChecked()
  await button('全选').click()
  await expect(page.getByLabel('选择 Third', { exact: true })).toBeChecked()
  expect(unexpected).toEqual([])
})

test('filters, groups and edits a persistent local playlist without changing the library', async ({ page, baseURL }) => {
  const unexpected = await blockOnlineMusic(page, baseURL!)
  await importFolder(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const tracks = page.getByTestId('local-track')
  await button('筛选').click()
  await page.getByLabel('按标签筛选').selectOption('lyrics')
  await expect(tracks).toHaveCount(1)
  await expect(tracks).toContainText('Second')
  await button('专辑').click()
  // Identical album names by different artists must not get merged.
  await expect(page.getByTitle('Field Notes', { exact: true })).toHaveCount(2)
  await page.getByRole('button', { name: /Field Notes.*Studio/ }).click()
  await expect(tracks).toHaveCount(1)
  await expect(tracks).toContainText('First')
  await button('全部歌曲').click()
  await expect(tracks).toHaveCount(2)
  await button('批量选择').click()
  await button('全选').click()
  await button('所选加入本地歌单').click()
  await page.getByLabel('本地歌单名称').fill('练习合集')
  await button('创建并加入').click()
  await button('本地歌单').click()
  await page.getByTitle('练习合集').click()
  await expect(page.getByRole('heading', { name: '练习合集' })).toBeVisible()
  await page.reload()
  await expect(tracks).toHaveCount(2)
  await button('批量选择').click()
  await page.getByRole('checkbox', { name: '选择 First' }).check()
  await button('移出此歌单').click()
  await expect(tracks).toHaveCount(1)
  await expect(tracks).toContainText('Second')
  await button('全部歌曲').click()
  await expect(tracks).toHaveCount(2)
  expect(unexpected).toEqual([])
})

test('combines saved local filters and compares duplicate candidates without writing files', async ({ page, baseURL }) => {
  const unexpected = await blockOnlineMusic(page, baseURL!)
  await importFolder(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const tracks = page.getByTestId('local-track')
  await button('筛选').click()
  await page.getByLabel('按格式筛选').selectOption('WAV')
  await button('添加条件').click()
  await page.getByLabel('条件字段 1').selectOption('duration')
  await page.getByLabel('条件值 1').fill('10')
  await button('添加条件').click()
  await page.getByLabel('条件字段 2').selectOption('hasCover')
  await expect(tracks).toHaveCount(1)
  await expect(tracks).toContainText('Second')
  await page.getByLabel('条件关系').selectOption({ label: '满足任意一项' })
  await expect(tracks).toHaveCount(2)
  await page.getByLabel('条件关系').selectOption({ label: '全部满足' })
  await button('保存筛选').click()
  await page.getByLabel('筛选方案名称').fill('带封面的录音')
  await button('保存方案').click()
  await expect(button('带封面的录音')).toBeVisible()
  await page.reload()
  await button('筛选').click()
  await button('带封面的录音').click()
  await expect(tracks).toHaveCount(1)
  await expect(tracks).toContainText('Second')
  await button('重置').click()
  await expect(tracks).toHaveCount(2)
  await button('整理音乐').click()
  await button('检查重复歌曲').click()
  await button('文件名').click()
  await button('逐字节比对').click()
  await expect(page.getByText('内容不同', { exact: true })).toBeVisible()
  await button('返回曲库').click()
  expect(Object.keys(await recordings(page))).toHaveLength(4)
  expect(unexpected).toEqual([])
})

test('compares and exports across folders but confines writes to a single authorized folder', async ({ page, baseURL }) => {
  const unexpected = await blockOnlineMusic(page, baseURL!)
  await importFolder(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.locator('input[type=file][accept*=".wav"]').setInputFiles({
    name: 'another.wav', mimeType: 'audio/wav', buffer: silence('First'),
  })
  await expect(page.getByTestId('local-track')).toHaveCount(1)
  await page.getByRole('link', { name: '全部音乐', exact: true }).filter({ visible: true }).click()
  await expect(page.getByTestId('local-track')).toHaveCount(3)
  await button('整理音乐').click()
  await expect(button('编辑标签')).toBeDisabled()
  await expect(button('批量添加封面')).toBeDisabled()
  await expect(button('匹配歌词')).toBeDisabled()
  await button('检查重复歌曲').click()
  await button('逐字节比对').click()
  await expect(page.getByText('完全相同', { exact: true })).toBeVisible()
  await button('返回曲库').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await button('整理音乐').click()
  await button('导出清单').click()
  await expect(button('M3U8')).toBeDisabled()
  await button('JSON').click()
  const preview = page.getByLabel('文件内容预览')
  await expect(preview).toContainText('Recordings/Part 1/demo.wav')
  await expect(preview).toContainText('临时文件/another.wav')
  await button('返回曲库').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await button('整理音乐').click()
  await page.getByLabel('要整理的文件夹').selectOption({ label: 'Recordings' })
  await expect(button('编辑标签')).toBeEnabled()
  await expect(page.getByText('Recordings · 当前结果 2 首')).toBeVisible()
  expect(unexpected).toEqual([])
})

test('distinguishes same-named libraries in filters, track details and folder actions', async ({ page, baseURL }) => {
  const unexpected = await blockOnlineMusic(page, baseURL!)
  await page.goto('/#/local')
  const input = page.locator('input[type=file][accept*=".wav"]')
  for (const title of ['First', 'Second']) {
    await input.setInputFiles({ name: 'demo.wav', mimeType: 'audio/wav', buffer: silence(title) })
    await expect(page.getByTestId('local-track')).toContainText(title)
  }
  await page.getByRole('link', { name: '全部音乐', exact: true }).filter({ visible: true }).click()
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  const filter = page.getByLabel('按文件夹筛选')
  await expect(filter.locator('option')).toHaveText(['所有文件夹', '临时文件', '临时文件 (2)'])
  await filter.selectOption({ label: '临时文件 (2)' })
  await expect(page.getByTestId('local-track')).toHaveCount(1)
  await page.getByRole('button', { name: '更多操作 Second' }).click()
  await expect(page.getByText('临时文件 (2)/demo.wav', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '管理文件夹', exact: true }).click()
  await expect(page.getByRole('button', { name: '移除 临时文件 (2)', exact: true })).toBeVisible()
  expect(unexpected).toEqual([])
})

test('each folder restores its own search and sort while the aggregate view includes both roots', async ({ page, baseURL }) => {
  const unexpected = await blockOnlineMusic(page, baseURL!)
  await importFolder(page)
  const tracks = page.getByTestId('local-track')
  const search = page.getByLabel('搜索本地音乐')
  const sort = page.getByLabel('本地音乐排序')
  const folder = (name: string) => page.getByRole('link', { name, exact: true }).filter({ visible: true })
  await page.evaluate(async encoded => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Archive', { create: true })
    const file = await dir.getFileHandle('demo.wav', { create: true })
    const writer = await file.createWritable()
    await writer.write(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)))
    await writer.close()
    sessionStorage.setItem('fixtureRoot', 'Archive')
  }, silence('Third').toString('base64'))
  await page.getByRole('button', { name: '添加文件夹', exact: true }).click()
  await expect(tracks).toHaveCount(1)
  await expect(tracks).toContainText('Third')
  await sort.selectOption('path')
  await search.fill('Third')
  await folder('Recordings').click()
  await expect(search).toHaveValue('')
  await expect(tracks).toHaveCount(2)
  await page.getByRole('button', { name: '文件夹', exact: true }).click()
  await page.getByRole('button', { name: '打开文件夹 Part 1' }).click()
  await expect(tracks).toHaveCount(1)
  await expect(tracks).toContainText('Second')
  await page.getByRole('button', { name: '全部歌曲', exact: true }).click()
  await sort.selectOption('artist')
  await search.fill('Recorder')
  await folder('Archive').click()
  await expect(search).toHaveValue('Third')
  await expect(sort).toHaveValue('path')
  await page.reload()
  await expect(search).toHaveValue('Third')
  await expect(tracks).toContainText('Third')
  await folder('Recordings').click()
  await expect(search).toHaveValue('Recorder')
  await expect(sort).toHaveValue('artist')
  await expect(tracks).toHaveCount(1)
  await folder('全部音乐').click()
  await expect(search).toHaveValue('')
  await expect(tracks).toHaveCount(3)
  expect(unexpected).toEqual([])
})

async function folderSettings(page: Page) {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('管理文件夹').click()
  await button('曲库设置 Recordings').click()
  return button
}

async function cacheText(page: Page, name: string) {
  return page.evaluate(async key => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('Recordings')
    const directory = await root.getDirectoryHandle('.lf_cache')
    try {
      return await (await (await directory.getFileHandle(key)).getFile()).text()
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error
    }
  }, name)
}

async function hasCache(page: Page) {
  return page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Recordings')
    try {
      await dir.getDirectoryHandle('.lf_cache')
      return true
    } catch (e) {
      if (e instanceof DOMException && e.name === 'NotFoundError') return false
      throw e
    }
  })
}

test('switches mobile libraries without losing the wall view, columns or current album', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  const unexpected = await blockOnlineMusic(page, baseURL!)
  await importFolder(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const picker = page.getByRole('combobox', { name: '切换音乐库' })
  await expect(picker).toHaveValue(/.+/)
  await button('自定义列').click()
  await page.getByRole('checkbox', { name: '显示文件路径' }).check()
  await button('完成').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await button('封面墙').click()
  await button('专辑').click()
  await page.getByRole('button', { name: /Field Notes.*Studio/ }).click()
  await expect(page.getByTestId('local-track')).toHaveCount(1)
  await picker.selectOption({ label: '全部音乐' })
  await expect(page.getByTestId('local-track')).toHaveCount(2)
  await expect(button('封面墙')).toBeVisible()
  await picker.selectOption({ label: 'Recordings' })
  await expect(page.getByRole('heading', { name: 'Field Notes' })).toBeVisible()
  await expect(button('列表视图')).toBeVisible()
  await button('列表视图').click()
  await expect(page.getByTestId('local-track')).toContainText('demo.wav')
  await button('流派').click()
  await page.getByTitle('未知流派', { exact: true }).click()
  await expect(page.getByTestId('local-track')).toHaveCount(2)
  await button('年代').click()
  await page.getByTitle('未知年代', { exact: true }).click()
  await expect(page.getByTestId('local-track')).toHaveCount(2)
  expect(unexpected).toEqual([])
})

test('read-only automatic checks find new files and opting out of view memory clears the query', async ({ page, baseURL }) => {
  const unexpected = await blockOnlineMusic(page, baseURL!)
  await importFolder(page)
  const search = page.getByLabel('搜索本地音乐')
  await search.fill('Recorder')
  await expect(page.getByTestId('local-track')).toHaveCount(1)
  await folderSettings(page)
  const remember = page.getByRole('checkbox', { name: '记住浏览位置' })
  const auto = page.getByRole('checkbox', { name: '自动检查变动' })
  await expect(remember).toBeChecked()
  await expect(auto).not.toBeChecked()
  await remember.uncheck()
  await auto.click()
  await expect(auto).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.evaluate(async encoded => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Recordings')
    const stream = await (await dir.getFileHandle('new.wav', { create: true })).createWritable()
    await stream.write(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)))
    await stream.close()
  }, silence('Third').toString('base64'))
  await page.reload()
  await expect(page.getByTestId('local-track')).toHaveCount(3)
  await expect(search).toHaveValue('')
  expect(await hasCache(page)).toBe(false)
  expect(await page.evaluate(() => sessionStorage.getItem('pickerCalls'))).toBe('1')
  expect(unexpected).toEqual([])
})

test('updates the player cover on rescan without restarting the current audio', async ({ page, baseURL }) => {
  const unexpected = await blockOnlineMusic(page, baseURL!)
  await importFolder(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('播放 Second').click()
  const audio = page.locator('audio')
  const art = page.locator('#album-cover img')
  await expect(art).toHaveAttribute('src', /^blob:/)
  await expect(page.locator('#player').getByLabel('播放进度')).toHaveAttribute('max', '10')
  const src = await audio.getAttribute('src')
  await audio.evaluate((el: HTMLAudioElement) => { el.pause(); el.currentTime = 4 })
  await page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Recordings')
    await (await dir.getDirectoryHandle('Part 1')).removeEntry('cover.png')
  })
  await button('管理文件夹').click()
  await button('重新扫描 Recordings').click()
  await expect(art).toHaveCount(0)
  await expect(audio).toHaveAttribute('src', src!)
  await expect(audio).toHaveJSProperty('paused', true)
  await expect(audio).toHaveJSProperty('currentTime', 4)
  expect(unexpected).toEqual([])
})

test('portable cache is opt-in, survives removal and restores metadata without walking the music tree', async ({ page, baseURL }) => {
  const unexpected = await blockOnlineMusic(page, baseURL!)
  // OPFS normally grants all requests. Deny the first write prompt and record
  // any later escalations independently from read-only folder access.
  await page.addInitScript(() => {
    const request = FileSystemHandle.prototype.requestPermission
    FileSystemHandle.prototype.requestPermission = function (options) {
      if (options?.mode !== 'readwrite') return request.call(this, options)
      const tries = Number(sessionStorage.getItem('writeTries')) + 1
      sessionStorage.setItem('writeTries', String(tries))
      return tries === 1 ? Promise.resolve('denied') : request.call(this, options)
    }
  })
  await importFolder(page)
  expect(await hasCache(page)).toBe(false)
  expect(await page.evaluate(() => sessionStorage.getItem('writeTries'))).toBeNull()
  const button = await folderSettings(page)
  await button('开启随库缓存').click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText(/权限|授权/)
  expect(await hasCache(page)).toBe(false)
  await button('开启随库缓存').click()
  await expect(button('关闭随库缓存')).toBeEnabled()
  await expect.poll(() => page.evaluate(async () => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('Recordings')
    const dir = await root.getDirectoryHandle('.lf_cache')
    try {
      const thumbs = await dir.getDirectoryHandle('thumbs')
      for await (const item of thumbs.values()) {
        if (item.kind === 'file' && item.name.endsWith('.jpg') && (await (item as FileSystemFileHandle).getFile()).size) return true
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'NotFoundError')) throw e
    }
    return false
  })).toBe(true)
  const files = await recordings(page)
  const index = JSON.parse(files['.lf_cache/index.json'].toString())
  expect(index).toMatchObject({ app: 'LyricFinder', version: 1, count: 2 })
  expect(index.tracks.map((t: { path: string }) => t.path).sort()).toEqual(['Part 1/demo.wav', 'demo.wav'])
  for (const t of index.tracks) {
    expect(t).not.toHaveProperty('rootId')
    expect(t).not.toHaveProperty('key')
  }
  await button('关闭随库缓存').click()
  await expect(button('开启随库缓存')).toBeEnabled()
  await button('移除 Recordings').click()
  await button('确认移除').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByTestId('local-track')).toHaveCount(0)
  expect(await hasCache(page)).toBe(true)
  await page.evaluate(async encoded => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('Recordings')
    const output = await (await root.getFileHandle('new.wav', { create: true })).createWritable()
    await output.write(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)))
    await output.close()
    const values = FileSystemDirectoryHandle.prototype.values
    FileSystemDirectoryHandle.prototype.values = function () {
      if (['Recordings', 'Part 1'].includes(this.name)) sessionStorage.setItem('walked', 'yes')
      return values.call(this)
    }
  }, silence('New').toString('base64'))
  await button('添加文件夹').click()
  await expect(page.getByTestId('local-track')).toHaveCount(2)
  expect(await page.evaluate(() => sessionStorage.getItem('walked'))).toBeNull()
  await folderSettings(page)
  await expect(button('开启随库缓存')).toBeEnabled()
  await button('重建索引').click()
  await expect(page.getByTestId('local-track')).toHaveCount(3)
  expect(await page.evaluate(() => sessionStorage.getItem('walked'))).toBe('yes')
  expect(await page.evaluate(() => sessionStorage.getItem('writeTries'))).toBe('2')
  const after = await recordings(page)
  expect(after['.lf_cache/index.json'].equals(files['.lf_cache/index.json'])).toBe(true)
  await button('清理随库缓存').click()
  await button('确认清理缓存').click()
  await expect.poll(() => hasCache(page)).toBe(false)
  expect(unexpected).toEqual([])
})

test('portable playlists restore nested paths into a new read-only library without duplicates', async ({ page, baseURL }) => {
  const unexpected = await blockOnlineMusic(page, baseURL!)
  await importFolder(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const tracks = page.getByTestId('local-track')
  await button('批量选择').click()
  await page.getByRole('checkbox', { name: '选择 Second' }).check()
  await button('所选加入本地歌单').click()
  await page.getByLabel('本地歌单名称').fill('外录精选')
  await button('创建并加入').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await folderSettings(page)
  await button('开启随库缓存').click()
  await button('保存歌单到曲库').click()
  await expect(button('确认保存歌单')).toBeVisible()
  const path = 'playlists.json'
  expect(await cacheText(page, path)).toBeUndefined()
  await button('确认保存歌单').click()
  await expect(page.getByText(/已保存 1 个随库歌单/)).toBeVisible()
  const saved = await cacheText(page, path)
  expect(JSON.parse(saved!)).toEqual({
    app: 'LyricFinder', version: 1, lists: [{ name: '外录精选', paths: ['Part 1/demo.wav'] }],
  })
  await button('移除 Recordings').click()
  await button('确认移除').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(tracks).toHaveCount(0)
  await button('添加文件夹').click()
  await expect(tracks).toHaveCount(2)
  await button('本地歌单').click()
  await expect(button('新建本地歌单')).toBeVisible()
  await expect(page.getByTitle('外录精选')).toHaveCount(0)
  await folderSettings(page)
  await expect(button('开启随库缓存')).toBeEnabled()
  await button('导入随库歌单').click()
  await expect(page.getByText(/已导入 1 个歌单/)).toBeVisible()
  await button('导入随库歌单').click()
  await expect(page.getByText(/未找到可导入的新歌单/)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.reload()
  await button('本地歌单').click()
  await page.getByTitle('外录精选', { exact: true }).click()
  await expect(tracks).toHaveCount(1)
  await expect(tracks).toContainText('Second')
  expect(await cacheText(page, path)).toBe(saved)
  expect(unexpected).toEqual([])
})

test('tag writes update the portable index without walking either source directory', async ({ page, baseURL }) => {
  const unexpected = await blockOnlineMusic(page, baseURL!)
  await importFolder(page)
  const button = await folderSettings(page)
  await button('开启随库缓存').click()
  await expect(button('关闭随库缓存')).toBeEnabled()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.evaluate(() => {
    const values = FileSystemDirectoryHandle.prototype.values
    FileSystemDirectoryHandle.prototype.values = function () {
      if (['Recordings', 'Part 1'].includes(this.name)) sessionStorage.setItem('walked', this.name)
      return values.call(this)
    }
  })
  await button('批量选择').click()
  await page.getByRole('checkbox', { name: '选择 Second' }).check()
  await button('整理音乐').click()
  await button('编辑标签').click()
  await page.getByRole('textbox', { name: '流派', exact: true }).fill('Jazz')
  await button('预览更改').click()
  await button('确认备份并替换').click()
  await expect(page.getByText('已写入 1 首，失败 0 首')).toBeVisible({ timeout: 15000 })
  await button('返回曲库').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(button('整理音乐')).toBeEnabled()
  await button('流派').click()
  await page.getByTitle('Jazz', { exact: true }).click()
  await expect(page.getByTestId('local-track')).toHaveCount(1)
  await expect(page.getByTestId('local-track')).toContainText('Second')
  const index = JSON.parse((await cacheText(page, 'index.json'))!)
  expect(index.tracks.filter((item: { genre?: string }) => item.genre === 'Jazz')).toMatchObject([{ path: 'Part 1/demo.wav' }])
  expect(await page.evaluate(() => sessionStorage.getItem('walked'))).toBeNull()
  expect(unexpected).toEqual([])
})

test('corrupt cache falls back to scanning and cleanup preserves unrelated files', async ({ page, baseURL }) => {
  const unexpected = await blockOnlineMusic(page, baseURL!)
  await importFolder(page, 'corrupt')
  await expect(page.getByText(/已改为扫描/)).toBeVisible()
  expect((await recordings(page))['.lf_cache/index.json'].toString()).toBe('{incomplete')
  const button = await folderSettings(page)
  await button('开启随库缓存').click()
  await expect(button('关闭随库缓存')).toBeEnabled()
  expect(JSON.parse((await cacheText(page, 'index.json'))!).count).toBe(2)
  await button('清理随库缓存').click()
  await button('确认清理缓存').click()
  await expect(button('开启随库缓存')).toBeEnabled()
  const after = await recordings(page)
  expect(after['.lf_cache/index.json']).toBeUndefined()
  expect(after['.lf_cache/notes.txt'].toString()).toBe('keep')
  expect(after['.lf_cache/thumbs/other.jpg'].toString()).toBe('unrelated')
  expect(after['demo.wav'].equals(silence('First'))).toBe(true)
  await expect(page.getByTestId('local-track')).toHaveCount(2)
  expect(unexpected).toEqual([])
})

test('a foreign directory named .lf_cache cannot be adopted or overwritten', async ({ page, baseURL }) => {
  const unexpected = await blockOnlineMusic(page, baseURL!)
  await importFolder(page, 'foreign')
  await expect(page.getByText(/已改为扫描/)).toBeVisible()
  const button = await folderSettings(page)
  await button('开启随库缓存').click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText(/无法识别|原文件/)
  const files = await recordings(page)
  expect(files['.lf_cache/lyricfinder.owner']).toBeUndefined()
  expect(files['.lf_cache/index.json'].toString()).toBe('{incomplete')
  expect(files['.lf_cache/notes.txt'].toString()).toBe('keep')
  expect(files['.lf_cache/thumbs/other.jpg'].toString()).toBe('unrelated')
  expect(unexpected).toEqual([])
})

test('preserves the previous index and favorites if a rescan runs out of storage', async ({ page, baseURL }) => {
  await blockOnlineMusic(page, baseURL!)
  await importFolder(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('收藏 First').click()
  await page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Recordings')
    await dir.removeEntry('demo.wav')
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'folders') throw new DOMException('Full', 'QuotaExceededError')
      return put.apply(this, args)
    }
  })
  await button('管理文件夹').click()
  await button('重新扫描 Recordings').click()
  await expect(page.getByText(/原索引已保留/)).toBeVisible()
  await expect(page.getByTestId('local-track')).toHaveCount(2)
  await page.reload()
  await expect(button('取消收藏 First')).toBeVisible()
})

test('a restored folder waits for a user gesture to request read access and keeps the index when denied', async ({ page, baseURL }) => {
  const unexpected = await blockOnlineMusic(page, baseURL!)
  await importFolder(page)
  // OPFS normally always grants access. Simulate a regular directory after the
  // previous session's permission expired, keeping the real handles and files.
  await page.addInitScript(() => {
    let granted = false
    const prompts: string[] = []
    Object.defineProperties(FileSystemHandle.prototype, {
      queryPermission: { value: async () => granted ? 'granted' : 'prompt' },
      requestPermission: { value: async (options?: { mode?: string }) => {
        prompts.push(options?.mode ?? 'read')
        sessionStorage.setItem('prompts', prompts.join(','))
        granted = prompts.length > 1
        return granted ? 'granted' : 'denied'
      } },
    })
  })
  await page.reload()
  const tracks = page.getByTestId('local-track')
  const grant = page.getByRole('button', { name: '重新授权 Recordings' })
  await expect(tracks).toHaveCount(2)
  await page.getByRole('button', { name: '管理授权' }).click()
  await expect(grant).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem('prompts'))).toBeNull()
  await grant.click()
  await expect(grant).toBeEnabled()
  await expect(page.getByRole('alert')).toContainText('未获得读取权限')
  await expect(tracks).toHaveCount(2)
  await grant.click()
  await expect(page.getByRole('button', { name: '重新扫描 Recordings' })).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem('prompts'))).toBe('read,read')
  await expect(tracks).toHaveCount(2)
  expect(unexpected).toEqual([])
})

test('narrow screens without the picker can play a directory selection and its local lyrics', async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => { Reflect.deleteProperty(window, 'showDirectoryPicker') })
  const unexpected = await blockOnlineMusic(page, baseURL!)
  const folder = testInfo.outputPath('Recordings')
  const sub = join(folder, 'Nested')
  await mkdir(sub, { recursive: true })
  await writeFile(join(sub, 'file.wav'), silence('Pocket'))
  await writeFile(join(sub, 'file.lrc'), '[00:00]移动端字幕')
  await page.goto('/#/local')
  const choose = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: '添加文件夹' }).click()
  await (await choose).setFiles(folder)
  await expect(page.getByTestId('local-track')).toHaveCount(1)
  await page.getByRole('button', { name: '播放 Pocket', exact: true }).click()
  const player = page.locator('#player')
  await expect(page.locator('audio')).toHaveAttribute('src', /^blob:/)
  await player.getByRole('button', { name: '暂停', exact: true }).click()
  await player.getByRole('button', { name: '打开歌词' }).click()
  await expect(page.locator('#lyrics .current-lyric')).toHaveText('移动端字幕')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: '正在播放' })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.reload()
  await expect(page.getByRole('button', { name: '添加文件夹' })).toBeVisible()
  await expect(page.getByTestId('local-track')).toHaveCount(0)
  expect(unexpected).toEqual([])
})

async function toolSession(page: Page, baseURL: string) {
  const unexpected = await blockOnlineMusic(page, baseURL)
  await importFolder(page)
  const picture = Buffer.from(await page.evaluate(() => {
    // Observe real OPFS calls after the fixture has been populated.
    const request = FileSystemHandle.prototype.requestPermission
    FileSystemHandle.prototype.requestPermission = function (options) {
      if (options?.mode === 'readwrite') sessionStorage.operations = (sessionStorage.operations || '') + 'grant '
      return request.call(this, options)
    }
    const create = FileSystemFileHandle.prototype.createWritable
    FileSystemFileHandle.prototype.createWritable = function (options) {
      sessionStorage.operations = (sessionStorage.operations || '') + this.name + ' '
      return create.call(this, options)
    }
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 48
    const context = canvas.getContext('2d')!
    context.fillStyle = '#ae5c30'
    context.fillRect(0, 0, 48, 48)
    return canvas.toDataURL().split(',')[1]
  }), 'base64')
  const operations = () => page.evaluate(() => (sessionStorage.getItem('operations') || '').trim())
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  return { picture, operations, button, unexpected }
}

test('the local single-cover editor writes only the chosen nested track and refreshes its tags', async ({ page, baseURL }) => {
  const { picture, operations, button, unexpected } = await toolSession(page, baseURL!)
  await button('更多操作 Second').click()
  await button('编辑封面').click()
  await expect(page.getByRole('heading', { name: 'Second', exact: true })).toBeVisible()
  await page.getByLabel('选择封面图片').setInputFiles({ name: 'fixture.png', mimeType: 'image/png', buffer: picture })
  await expect(button('导出带封面的副本')).toBeEnabled()
  await button('备份并替换原文件').click()
  await expect(page.getByText(/替换「Part 1\/demo\.wav」/)).toBeVisible()
  expect(await operations()).toBe('')
  await button('确认备份并替换').click()
  await expect(page.getByText('已更新封面并保留原文件备份。')).toBeVisible({ timeout: 15000 })
  expect(await operations()).toBe('grant demo.wav demo.wav')
  // Reopen the detail dialog before the post-write metadata read can finish.
  await page.evaluate(() => {
    const original = FileSystemFileHandle.prototype.getFile
    const gate = new Promise<void>(resolve => window.addEventListener('resume-metadata', () => {
      FileSystemFileHandle.prototype.getFile = original
      resolve()
    }, { once: true }))
    FileSystemFileHandle.prototype.getFile = async function () {
      if (this.name === 'demo.wav') await gate
      return original.call(this)
    }
  })
  await button('返回曲库').click()
  await expect(page.getByTestId('local-track')).toHaveCount(2)
  await button('更多操作 Second').click()
  await expect(page.getByRole('dialog', { name: '歌曲信息' })).toBeVisible()
  await expect(button('编辑封面')).toBeDisabled()
  await page.evaluate(() => window.dispatchEvent(new Event('resume-metadata')))
  await expect(page.getByText('内嵌封面', { exact: true })).toBeVisible()
  await expect(button('编辑封面')).toBeEnabled()
  const files = await recordings(page)
  const backups = Object.keys(files).filter(path => path.includes('LyricFinder-备份-'))
  expect(backups).toEqual([expect.stringMatching(/^Part 1\/LyricFinder-备份-[^/]+\/demo\.wav$/)])
  expect(files[backups[0]].equals(silence('Second', 'Recorder'))).toBe(true)
  expect(files['Part 1/demo.wav'].includes(picture)).toBe(true)
  expect(files['demo.wav'].equals(silence('First'))).toBe(true)
  expect(await page.evaluate(() => sessionStorage.getItem('pickerCalls'))).toBe('1')
  expect(unexpected).toEqual([])
})

test('local batch cover and lyric tools stay within the selection and rescan on return', async ({ page, baseURL }) => {
  const { picture, operations, button, unexpected } = await toolSession(page, baseURL!)
  const requests: unknown[] = []
  await page.route('https://p1.music.126.net/**', route => route.fulfill({ body: picture, contentType: 'image/png' }))
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/auth/session') return route.fallback()
    requests.push([path, route.request().postDataJSON()])
    const album = { id: 11, name: 'Field Notes', artist: 'Studio', cover_img: 'https://p1.music.126.net/fixture.png' }
    if (path === '/api/search/album') return route.fulfill({ json: { albums: [album], count: 1 } })
    if (path === '/api/album/cover') return route.fulfill({ body: picture, contentType: 'image/png' })
    if (path === '/api/search/song') return route.fulfill({ json: {
      songs: [{ id: 31, title: 'First', artists: [{ id: 14, name: 'Studio' }], album }], count: 1,
    } })
    if (path === '/api/song/lyric') return route.fulfill({ json: { lyric: '[00:00.000]本地测试字幕' } })
    return route.fallback()
  })
  async function prepare(tool: string) {
    await button('批量选择').click()
    await page.getByRole('checkbox', { name: '选择 First' }).check()
    await button('整理音乐').click()
    await expect(button('单曲添加封面')).toBeVisible()
    await button(tool).click()
  }
  await prepare('批量添加封面')
  await expect(page.getByText('匹配成功')).toBeVisible()
  await button('备份并写入 (1)').click()
  expect(await operations()).toBe('')
  await button('确认备份并替换').click()
  await expect(page.getByText('已写入 1 首，失败 0 首')).toBeVisible({ timeout: 15000 })
  await button('返回曲库').click()
  const track = page.getByTestId('local-track').filter({ hasText: 'First' })
  await expect(track.locator('img')).toHaveAttribute('src', /^blob:/)
  await prepare('匹配歌词')
  const row = page.getByRole('row').filter({ hasText: 'First' })
  await expect(row).toContainText('待下载')
  await row.locator('label.el-checkbox').click()
  expect(await operations()).toBe('grant demo.wav demo.wav')
  await button('下载勾选歌词 (1)').click()
  await expect(row).toContainText('已完成')
  await button('返回曲库').click()
  await expect(track).toContainText('词')
  expect(await operations()).toBe('grant demo.wav demo.wav grant demo.lrc')
  const files = await recordings(page)
  expect(files['demo.wav'].includes(picture)).toBe(true)
  expect(files['demo.lrc'].toString()).toContain('本地测试字幕')
  expect(files['Part 1/demo.wav'].equals(silence('Second', 'Recorder'))).toBe(true)
  expect(files['Part 1/demo.lrc'].toString()).toBe('[00:00.00]第一条本地字幕\n[00:04.00]第二条本地字幕')
  expect(await page.evaluate(() => sessionStorage.getItem('pickerCalls'))).toBe('1')
  expect(requests).toEqual([
    ['/api/search/album', { key: 'Field Notes Studio' }], ['/api/album/cover', { id: 11 }],
    ['/api/search/song', { key: 'First Studio', offset: 0 }], ['/api/song/lyric', { id: 31 }],
  ])
  expect(unexpected).toEqual([])
})

test('exports local playlists and edits album tags across folders with verified backups', async ({ page, baseURL }) => {
  const { operations, button, unexpected } = await toolSession(page, baseURL!)
  await button('整理音乐').click()
  await expect(button('单曲添加封面')).toHaveCount(0)
  await button('导出清单').click()
  async function download(format: string) {
    if (format !== 'M3U8') await button(format).click()
    const event = page.waitForEvent('download')
    await button('导出 ' + format).click()
    const file = await event
    expect(file.suggestedFilename().endsWith('.' + format.toLowerCase())).toBe(true)
    return readFile(await file.path(), 'utf8')
  }
  const playlist = await download('M3U8')
  expect(playlist.trim().split(/\r?\n/)).toEqual([
    '#EXTM3U', '#EXTINF:10,Studio - First', './demo.wav', '#EXTINF:10,Recorder - Second', './Part 1/demo.wav',
  ])
  const csv = await download('CSV')
  expect(csv).toContain('相对路径,歌名,歌手,专辑')
  expect(csv).toContain('"Part 1/demo.wav","Second","Recorder","Field Notes"')
  const metadata = JSON.parse(await download('JSON'))
  expect(metadata).toMatchObject({
    version: 1, name: expect.any(String),
    tracks: [{ path: 'demo.wav', title: 'First' }, { path: 'Part 1/demo.wav', title: 'Second', hasLyrics: true }],
  })
  for (const track of metadata.tracks) {
    expect(track).not.toHaveProperty('rootId')
    expect(track).not.toHaveProperty('key')
  }
  await button('返回曲库').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await button('整理音乐').click()
  await button('编辑标签').click()
  await page.getByRole('checkbox', { name: '修改 专辑', exact: true }).check()
  await page.getByRole('textbox', { name: '专辑', exact: true }).fill('傍晚练习')
  await button('预览更改').click()
  await expect(button('确认备份并替换')).toBeEnabled()
  expect(await operations()).toBe('')
  await button('确认备份并替换').click()
  await expect(page.getByText('已写入 2 首，失败 0 首')).toBeVisible({ timeout: 15000 })
  await button('返回曲库').click()
  const updated = page.getByTestId('local-track').filter({ hasText: '傍晚练习' })
  await expect(updated).toHaveCount(2)
  const files = await recordings(page)
  const backups = Object.keys(files).filter(path => path.startsWith('LyricFinder-备份-'))
  expect(backups).toHaveLength(2)
  const backup = backups[0].split('/')[0]
  expect(files[backup + '/demo.wav'].equals(silence('First'))).toBe(true)
  expect(files[backup + '/Part 1/demo.wav'].equals(silence('Second', 'Recorder'))).toBe(true)
  expect(await operations()).toBe('grant demo.wav demo.wav demo.wav demo.wav')
  await page.reload()
  await expect(updated).toHaveCount(2)
  expect(unexpected).toEqual([])
})
