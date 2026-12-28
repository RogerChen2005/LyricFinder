import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app'

const album = vi.hoisted(() => vi.fn())
const get = vi.hoisted(() => vi.fn())
vi.mock('../src/lib/netease', () => ({ album }))
vi.mock('axios', () => ({ default: { get } }))

let app: Awaited<ReturnType<typeof buildApp>>
const cover = (picUrl?: string) => ({ body: { album: { picUrl } } })
const post = (payload: object, loggedIn = false) => app.inject({
  method: 'POST', url: '/api/album/cover', payload, cookies: loggedIn ? { lf_session: 'a' } : {},
})

beforeEach(async () => {
  vi.resetAllMocks()
  app = await buildApp({ serverCookie: 'server-audio' })
  app.accounts.sessions.set('a', {
    userId: 1, cookie: 'listener', expires: Date.now() + 60_000,
    profile: { userid: 1, nickname: 'test', avatarUrl: '', backgroundUrl: '', signature: '', isvip: false, status: 0 },
  })
})
afterEach(async () => { await app.close() })

it.each([
  [true, 'listener', '89504e470d0a1a0a', 'image/png'],
  [false, '', 'ffd8ffe0', 'image/jpeg'],
] as const)('returns artwork with only the listener identity on the album lookup (%s)', async (login, cookie, hex, mime) => {
  const data = Buffer.from(hex, 'hex')
  album.mockResolvedValue(cover('http://p1.music.126.net/test'))
  get.mockResolvedValue({ data })
  const response = await post({ id: 42 }, login)
  expect(album).toHaveBeenCalledWith({ id: 42, cookie })
  expect(get).toHaveBeenCalledWith('https://p1.music.126.net/test', {
    responseType: 'arraybuffer', maxRedirects: 0, timeout: 8000, maxContentLength: 8 * 1024 * 1024,
  })
  expect(response.statusCode).toBe(200)
  expect(response.headers['content-type']).toBe(mime)
  expect(response.rawPayload).toEqual(data)
})

it('rejects client URLs, foreign sources, missing covers and non-images', async () => {
  expect((await post({ id: 42, url: 'https://invalid.example' })).statusCode).toBe(400)
  expect(album).not.toHaveBeenCalled()
  album.mockResolvedValueOnce(cover()).mockResolvedValueOnce(cover('https://music.126.net.invalid.example/a'))
  expect((await post({ id: 42 })).statusCode).toBe(404)
  expect((await post({ id: 42 })).statusCode).toBe(502)
  expect(get).not.toHaveBeenCalled()
  album.mockResolvedValueOnce(cover('https://p2.music.126.net/test'))
  get.mockResolvedValue({ data: Buffer.from('<html>') })
  expect((await post({ id: 42 })).statusCode).toBe(502)
})
