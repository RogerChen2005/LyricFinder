import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

// One second of 8 kHz PCM silence. Keep a recognizable sample to check the payload.
function track() {
  const bytes = Buffer.alloc(44 + 16000)
  bytes.write('RIFF')
  bytes.writeUInt32LE(bytes.length - 8, 4)
  bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(8000, 24)
  bytes.writeUInt32LE(16000, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36)
  bytes.writeUInt32LE(16000, 40)
  bytes.writeInt16LE(1, 44)
  return { name: 'Local.wav', mimeType: 'audio/wav', buffer: bytes }
}

test('writes and replaces a front cover locally, sending only explicit album requests', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const posted: unknown[] = []
  const first = track()
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 32
    return ['#135895', '#e47a52'].map(color => {
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = color
      ctx.fillRect(0, 0, 32, 32)
      return canvas.toDataURL().split(',')[1]
    })
  })
  const [local, remote] = png.map(value => Buffer.from(value, 'base64'))
  await page.route('**/*', route => {
    const req = route.request()
    const { origin, pathname } = new URL(req.url())
    if (req.method() === 'POST') posted.push([pathname, req.postDataJSON()])
    if (origin !== new URL(baseURL!).origin) return route.abort()
    if (!pathname.startsWith('/api/')) return route.continue()
    if (pathname === '/api/auth/session') return route.fulfill({ json: { profile: null, serverConfigured: true } })
    if (pathname === '/api/search/album') return route.fulfill({ json: {
      albums: [{ id: 42, name: 'Test Album', artist: 'Fixture', cover_img: '' }], count: 1,
    } })
    if (pathname === '/api/album/cover') return route.fulfill({ body: remote, contentType: 'image/png' })
    return route.abort()
  })
  await page.goto('/#/tools/FolderCover')
  const audio = page.getByLabel('选择音频文件')
  const image = page.getByLabel('选择封面图片')
  const save = page.getByRole('button', { name: '导出带封面的副本' })
  async function download() {
    const event = page.waitForEvent('download')
    await save.click()
    const file = await event
    expect(file.suggestedFilename()).toBe('Local (封面).wav')
    const data = await readFile(await file.path())
    expect(data.includes(first.buffer.subarray(44))).toBe(true)
    return data
  }

  await audio.setInputFiles(first)
  await expect(page.getByText('未嵌入封面')).toBeVisible()
  await image.setInputFiles({ name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('bad') })
  await expect(page.getByRole('alert')).toContainText('JPG')
  await expect(save).toBeDisabled()
  await image.setInputFiles({ name: 'local.png', mimeType: 'image/png', buffer: local })
  await expect(page.getByAltText('新封面')).toBeVisible()
  const result = await download()
  expect(result.includes(local)).toBe(true)
  await audio.setInputFiles({ ...first, buffer: result })
  await expect(page.getByAltText('原封面')).toBeVisible()
  await page.getByRole('button', { name: '搜索专辑' }).click()
  await page.getByLabel('专辑名或歌手').fill('Test')
  expect(posted).toEqual([])
  await page.getByRole('button', { name: '搜索', exact: true }).click()
  const album = page.getByRole('button', { name: /Test Album/ })
  await album.click()
  await page.getByRole('button', { name: '撤销' }).click()
  await expect(save).toBeDisabled()
  await expect(page.getByAltText('原封面')).toBeVisible()
  await album.click()
  const replacement = await download()
  expect(replacement.includes(remote)).toBe(true)
  expect(replacement.includes(local)).toBe(false)
  expect(posted).toEqual([
    ['/api/search/album', { key: 'Test' }],
    ['/api/album/cover', { id: 42 }],
    ['/api/album/cover', { id: 42 }],
  ])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})
