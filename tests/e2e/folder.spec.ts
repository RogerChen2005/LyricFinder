import { expect, test } from '@playwright/test'

test('folder matching respects explicit selection and skips existing lyrics', async ({ page, baseURL }) => {
  const searches: string[] = []
  const lyrics: number[] = []
  const writes: { name: string; text: string }[] = []
  await page.exposeFunction('recordWrite', (name: string, text: string) => writes.push({ name, text }))
  await page.addInitScript(() => {
    // Empty PCM header exercises the browser metadata parser without a recording.
    const wav = new Uint8Array([
      82, 73, 70, 70, 36, 0, 0, 0, 87, 65, 86, 69, 102, 109, 116, 32, 16, 0, 0, 0,
      1, 0, 1, 0, 64, 31, 0, 0, 128, 62, 0, 0, 2, 0, 16, 0, 100, 97, 116, 97, 0, 0, 0, 0
    ])
    const directory = {
      name: 'fixtures',
      async *values() {
        for (const name of ['a.wav', 'b.wav', 'existing.wav', 'existing.LRC']) {
          yield { name, kind: 'file', getFile: async () => new File([wav], name, { type: 'audio/wav' }) }
        }
      },
      async getFileHandle(name: string, options?: FileSystemGetFileOptions) {
        if (!options?.create) throw new DOMException('', 'NotFoundError')
        return {
          getFile: async () => new File([], name),
          createWritable: () => ({
            async write(blob: Blob) {
              const { recordWrite } = window as typeof window & { recordWrite: (name: string, text: string) => Promise<void> }
              await recordWrite(name, await blob.text())
            },
            async close() {}
          })
        }
      }
    }
    Object.defineProperty(window, 'showDirectoryPicker', { value: async () => directory })
  })
  await page.route('**/*', route => {
    const request = route.request()
    const { origin, pathname } = new URL(request.url())
    if (origin !== new URL(baseURL!).origin) return route.abort()
    if (!pathname.startsWith('/api/')) return route.continue()
    if (pathname === '/api/auth/session') return route.fulfill({ json: { profile: null, serverConfigured: false } })
    const body = request.postDataJSON()
    if (pathname === '/api/search/song') {
      searches.push(body.key)
      const song = {
        id: body.key === 'a' ? 1 : 2, title: body.key, artists: [{ id: 3, name: 'Test' }],
        album: { id: 4, name: 'Fixture' }
      }
      return route.fulfill({ json: { songs: [song], count: 1 } })
    }
    if (pathname === '/api/song/lyric') {
      lyrics.push(body.id)
      return route.fulfill({ json: { lyric: '[00:01]A', tlyric: '[00:01.00]B' } })
    }
    return route.abort()
  })

  await page.goto('/#/tools/FolderLyric')
  await page.getByRole('button', { name: '选择文件夹' }).click()
  const track = (name: string) => page.getByRole('row').filter({ hasText: name })
  await expect(track('existing.wav')).toContainText('已存在')
  await expect(track('a.wav')).toContainText('待确认')
  await expect(track('b.wav')).toContainText('待确认')
  expect(searches.sort()).toEqual(['a', 'b'])
  for (const name of ['a.wav', 'b.wav']) {
    const row = track(name)
    await expect(row.getByRole('checkbox')).toBeDisabled()
    await row.getByRole('button', { name: '确认' }).click()
    await row.locator('label.el-checkbox').click()
  }
  const download = page.getByRole('button', { name: /下载勾选歌词/ })
  await expect(download).toContainText('(2)')
  await track('b.wav').locator('label.el-checkbox').click()
  await expect(download).toContainText('(1)')
  await download.click()
  await expect(track('a.wav')).toContainText('已完成')
  await expect(track('b.wav')).toContainText('待下载')
  await expect(download).toBeDisabled()
  expect(lyrics).toEqual([1])
  expect(writes).toEqual([{ name: 'a.lrc', text: '[00:01.000]A\n[00:01.000]B' }])
})
