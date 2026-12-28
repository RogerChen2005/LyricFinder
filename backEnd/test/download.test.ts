import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app'

const sdk = vi.hoisted(() => ({ song_download_url_v1: vi.fn(), song_detail: vi.fn() }))
const get = vi.hoisted(() => vi.fn())
const taglib = vi.hoisted(() => ({
  File: { createFromPath: vi.fn() },
  Picture: { fromData: vi.fn() },
  ByteVector: { fromByteArray: vi.fn() },
  PictureType: { FrontCover: 3 },
}))
vi.mock('../src/lib/netease', () => sdk)
vi.mock('axios', () => ({ default: { get } }))
vi.mock('node-taglib-sharp', () => taglib)

let app: Awaited<ReturnType<typeof buildApp>>
let root: string
const bytes = (id: number) => Buffer.from([id, 0, 255])
const media = (url: string) => ({ body: { code: 200, data: { url, type: 'mp3' } } })
const song = (id: number, picUrl?: string) => ({
  body: { songs: [{ id, name: 'Fixture', ar: [{ id: 1, name: 'A' }], al: { id: 2, name: 'Test', picUrl } }] },
})

beforeEach(async () => {
  vi.resetAllMocks()
  // Use real filesystem streams, but inspect only this test's own temporary directory.
  root = await mkdtemp(join(tmpdir(), 'lf-download-test-'))
  for (const name of ['TMPDIR', 'TEMP', 'TMP']) vi.stubEnv(name, root)
  app = await buildApp({ serverCookie: 'catalog', staticDir: join(root, 'unused') })
  for (const userId of [1, 2]) {
    app.accounts.sessions.set('user-' + userId, {
      userId, cookie: 'personal-' + userId, expires: Date.now() + 3600_000,
      profile: { userid: userId, nickname: 'fixture', avatarUrl: '', backgroundUrl: '', signature: '', isvip: false, status: 0 },
    })
  }
  sdk.song_download_url_v1.mockImplementation(({ id }) => media('http://fixture.music.126.net/' + id))
  sdk.song_detail.mockImplementation(({ ids }) => song(Number(ids)))
  get.mockImplementation((url: string) => ({ data: Readable.from([bytes(Number(new URL(url).pathname.slice(1)))]) }))
  taglib.File.createFromPath.mockImplementation(() => ({ tag: {}, save: vi.fn(), dispose: vi.fn() }))
})

afterEach(async () => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  try {
    await app.close()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

function post(url: string, payload: object, account: number) {
  return app.inject({
    method: 'POST', url, payload,
    cookies: account ? { lf_session: 'user-' + account } : {},
  })
}
const prepare = (id: number, account = 1) =>
  post('/api/download/music', { query: { id }, options: { mode: 0, level: 'exhigh' } }, account)
const take = (fileId: string, account = 1) => post('/api/file', { fileId }, account)
const expectClean = () => vi.waitFor(async () => expect(await readdir(root)).toEqual([]))

describe('download tickets', () => {
  it.each([[0, ''], [1, 'personal-1'], [2, 'personal-2']] as const)(
    'separates audio and metadata credentials for user %s', async (account, cookie) => {
      expect((await prepare(7, account)).statusCode).toBe(200)
      expect(sdk.song_download_url_v1).toHaveBeenCalledWith(expect.objectContaining({ cookie: 'catalog' }))
      expect(sdk.song_detail).toHaveBeenCalledWith({ ids: '7', cookie })
    })

  it('isolates concurrent same-name jobs and deletes each file after its single use', async () => {
    const [first, second] = await Promise.all([prepare(7), prepare(8)])
    for (const result of [first, second]) {
      expect(result.statusCode).toBe(200)
      expect(result.json()).toEqual({ filename: 'A - Fixture.mp3', fileId: expect.any(String) })
    }
    expect(sdk.song_download_url_v1).toHaveBeenCalledWith({ id: 7, level: 'exhigh', cookie: 'catalog' })
    expect(get).toHaveBeenCalledWith('https://fixture.music.126.net/7',
      expect.objectContaining({ maxRedirects: 0, responseType: 'stream' }))
    const paths = taglib.File.createFromPath.mock.calls.map(([path]) => path)
    expect(new Set(paths.map(path => dirname(path))).size).toBe(2)
    expect(await readdir(root)).toHaveLength(2)
    for (const { value: track } of taglib.File.createFromPath.mock.results) {
      expect(track.tag).toEqual({ title: 'Fixture', album: 'Test', performers: ['A'] })
      expect(track.save).toHaveBeenCalledOnce()
      expect(track.dispose).toHaveBeenCalledOnce()
    }

    const ticket = first.json().fileId
    expect(ticket).not.toBe(second.json().fileId)
    const duplicate = await Promise.all([take(ticket), take(ticket)])
    expect(duplicate.map(r => r.statusCode).sort()).toEqual([200, 404])
    const received = duplicate.find(r => r.statusCode === 200)!
    expect(received.rawPayload).toEqual(bytes(7))
    expect(received.headers['content-type']).toBe('application/octet-stream')
    expect(received.headers['content-length']).toBe('3')
    expect(received.headers['content-disposition']).toContain('A%20-%20Fixture.mp3')
    await vi.waitFor(async () => expect(await readdir(root)).toHaveLength(1))
    expect((await take(second.json().fileId)).rawPayload).toEqual(bytes(8))
    await expectClean()
  })

  it.each([
    ['emoji at a UTF-16 truncation boundary', '📻' + 'x'.repeat(143) + '🎧'.repeat(40)],
    ['multibyte title', '📻' + '测'.repeat(180)],
  ])('returns a valid filename of at most 255 UTF-8 bytes for %s', async (_, title) => {
    const metadata = song(7)
    metadata.body.songs[0].name = title
    sdk.song_detail.mockResolvedValueOnce(metadata)
    const result = await prepare(7)
    expect(result.statusCode).toBe(200)
    const { fileId, filename } = result.json()
    expect(filename).toContain('📻')
    expect(filename).toMatch(/\.mp3$/)
    expect(Buffer.byteLength(filename, 'utf8')).toBeLessThanOrEqual(255)
    expect(Buffer.from(filename).toString('utf8')).toBe(filename)
    const received = await take(fileId)
    expect(received.rawPayload).toEqual(bytes(7))
    expect(received.headers['content-disposition']).toContain(encodeURIComponent(filename))
    await expectClean()
  })

  it('only allows the originating account to redeem a ticket, without consuming it on denial', async () => {
    const { fileId } = (await prepare(7)).json()
    expect((await take(fileId, 2)).statusCode).toBe(404)
    expect((await take(fileId, 0)).statusCode).toBe(404)
    expect((await take(fileId, 1)).rawPayload).toEqual(bytes(7))
    await expectClean()
  })

  it('expires an unclaimed ticket and cleans up its directory', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { fileId } = (await prepare(7)).json()
    expect(await readdir(root)).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    vi.useRealTimers()
    expect((await take(fileId)).statusCode).toBe(404)
    await expectClean()
  })

  it('cleans up a partially written file after an upstream stream failure', async () => {
    async function* interrupted() {
      yield bytes(1)
      throw new Error('mock upstream disconnected')
    }
    get.mockResolvedValueOnce({ data: Readable.from(interrupted()) })
    const result = await prepare(7)
    expect(result.statusCode).toBe(502)
    expect(result.body).not.toContain('mock upstream')
    expect(taglib.File.createFromPath).not.toHaveBeenCalled()
    await expectClean()
  })

  it('disposes the tag writer and removes the file if tagging fails', async () => {
    const dispose = vi.fn()
    taglib.File.createFromPath.mockReturnValueOnce({ tag: {}, save() { throw new Error('invalid tags') }, dispose })
    expect((await prepare(7)).statusCode).toBe(502)
    expect(dispose).toHaveBeenCalledOnce()
    await expectClean()
  })

  it('does not request metadata or media when download permission was denied', async () => {
    sdk.song_download_url_v1.mockResolvedValueOnce({ body: { code: 403 } })
    expect((await prepare(7)).statusCode).toBe(403)
    expect(sdk.song_detail).not.toHaveBeenCalled()
    expect(get).not.toHaveBeenCalled()
    await expectClean()
  })

  it('rejects an external media source and skips an external cover without fetching either', async () => {
    sdk.song_download_url_v1.mockResolvedValueOnce(media('https://cdn.example.invalid/music'))
    expect((await prepare(7)).statusCode).toBe(502)
    expect(get).not.toHaveBeenCalled()
    sdk.song_detail.mockResolvedValueOnce(song(8, 'https://cdn.example.invalid/cover'))
    const result = await prepare(8)
    expect(result.statusCode).toBe(200)
    expect(get).toHaveBeenCalledExactlyOnceWith('https://fixture.music.126.net/8',
      expect.objectContaining({ maxRedirects: 0 }))
    expect((await take(result.json().fileId)).rawPayload).toEqual(bytes(8))
    await expectClean()
  })
})
