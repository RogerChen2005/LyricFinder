import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app'
import { loadServerCookie } from '../src/config'

const sdk = vi.hoisted(() => ({
  login_qr_key: vi.fn(), login_qr_create: vi.fn(), login_qr_check: vi.fn(), user_account: vi.fn(),
  cloudsearch: vi.fn(), song_url_v1: vi.fn(), song_detail: vi.fn(), lyric: vi.fn(), recommend_songs: vi.fn(),
  artists: vi.fn(), artist_album: vi.fn(), album: vi.fn(),
  record_recent_song: vi.fn(), homepage_block_page: vi.fn(), playlist_create: vi.fn(), like: vi.fn(), playlist_subscribe: vi.fn(),
}))
vi.mock('../src/lib/netease', () => sdk)

let app: Awaited<ReturnType<typeof buildApp>>
const ok = (data: object) => ({ status: 200, body: { code: 200, ...data } })
const song = { id: 7, name: 'Fixture', ar: [{ id: 1, name: 'A' }], al: { id: 3, name: 'Test' } }
beforeEach(() => {
  vi.resetAllMocks()
  sdk.login_qr_key.mockResolvedValue(ok({ data: { unikey: 'qr-key' } }))
  sdk.login_qr_create.mockResolvedValue(ok({ data: { qrimg: 'data:image/png;base64,AAAA' } }))
  sdk.login_qr_check.mockResolvedValue(ok({ code: 803, cookie: 'private-value' }))
  sdk.user_account.mockResolvedValue(ok({ profile: { userId: 8, nickname: 'fixture' } }))
})
afterEach(async () => { await app.close() })

function post(url: string, cookies: Record<string, string> = {}, payload = {}) {
  return app.inject({ method: 'POST', url: '/api/' + url, cookies, payload })
}
const status = (cookies: Record<string, string> = {}) =>
  app.inject({ method: 'GET', url: '/api/auth/session', cookies })

async function login() {
  const qr = await post('auth/qr')
  expect(qr.statusCode).toBe(200)
  expect(qr.json()).toEqual({ qrimg: 'data:image/png;base64,AAAA' })
  expect(sdk.login_qr_create).toHaveBeenCalledWith({ key: 'qr-key', qrimg: true, platform: 'web' })
  const challenge = qr.cookies.find(c => c.name === 'lf_login')!
  expect(challenge).toMatchObject({ httpOnly: true, secure: true, path: '/api' })
  const check = await post('auth/qr/check', { lf_login: challenge.value })
  expect(check.json()).toMatchObject({ code: 803, profile: { userid: 8 } })
  expect(check.body).not.toContain('private-value')
  expect(check.headers['set-cookie']).not.toContain('private-value')
  const session = check.cookies.find(c => c.name === 'lf_session')!
  expect(session).toMatchObject({ httpOnly: true, secure: true, path: '/api', maxAge: 86400 })
  expect(check.headers['set-cookie']?.toString()).toContain('SameSite=Strict')
  return { lf_session: session.value }
}

it.each([
  { time: 30000, freeTrialInfo: { start: 0, end: 30 }, expected: { trial: true, durationMs: 30000 } },
  { time: 261466, freeTrialInfo: null, expected: { trial: false, durationMs: 261466 } },
  { time: undefined, freeTrialInfo: null, expected: { trial: false } },
  { time: -1, freeTrialInfo: null, expected: { trial: false } },
])('reports only the playback grant and its available duration for time=$time', async ({ time, freeTrialInfo, expected }) => {
  app = await buildApp()
  sdk.song_url_v1.mockResolvedValue(ok({ data: [{ url: 'fixture', type: 'mp3', time, freeTrialInfo }] }))
  const reply = await post('song/url', {}, { id: 7 })
  expect(reply.statusCode).toBe(200)
  expect(reply.json()).toEqual({ id: 7, url: 'fixture', type: 'mp3', ...expected })
  expect(sdk.song_detail).not.toHaveBeenCalled()
})

it('uses the current login for local catalog requests and returns to guest access on logout', async () => {
  const serverCookie = loadServerCookie({ LYRICFINDER_TARGET: 'local', NCM_COOKIE: 'catalog-value' })
  app = await buildApp({ serverCookie, secure: true })
  sdk.song_detail.mockResolvedValue(ok({ songs: [song] }))
  const detail = async (cookies = {}) => {
    expect((await post('song/detail', cookies, { id: 7 })).statusCode).toBe(200)
    return sdk.song_detail.mock.lastCall![0].cookie
  }

  expect((await status()).json()).toEqual({ profile: null, serverConfigured: false })
  expect(await detail()).toBe('')
  const first = await login()
  sdk.login_qr_check.mockResolvedValueOnce(ok({ code: 803, cookie: 'other-value' }))
  const second = await login()
  expect(await detail(first)).toBe('private-value')
  expect(await detail(second)).toBe('other-value')
  sdk.song_url_v1.mockResolvedValue(ok({ data: [{ url: 'fixture', type: 'mp3' }] }))
  await post('song/url', first, { id: 7 })
  expect(sdk.song_url_v1.mock.lastCall![0].cookie).toBe('private-value')
  expect(await detail()).toBe('')
  await post('auth/logout', first)
  expect(await detail(first)).toBe('')
  expect(await detail(second)).toBe('other-value')
})

describe('server sessions', () => {
  beforeEach(async () => {
    const serverCookie = loadServerCookie({ LYRICFINDER_TARGET: 'server', NCM_COOKIE: 'catalog-value' })
    app = await buildApp({ serverCookie, secure: true })
  })

  it('keeps a browser challenge through repeated waiting and confirmation polls', async () => {
    sdk.login_qr_check.mockResolvedValueOnce(ok({ code: 801 }))
      .mockResolvedValueOnce(ok({ code: 801 }))
      .mockResolvedValueOnce(ok({ code: 802 }))
    const qr = await post('auth/qr')
    expect(qr.headers['cache-control']).toBe('no-store')
    const challenge = qr.cookies.find(c => c.name === 'lf_login')!
    expect(challenge).toMatchObject({ path: '/api', maxAge: 180, httpOnly: true, secure: true })
    const browser = { lf_login: challenge.value }
    for (const code of [801, 801, 802, 803]) {
      const result = await post('auth/qr/check', browser)
      expect(result.headers['cache-control']).toBe('no-store')
      expect(result.json().code).toBe(code)
      expect(result.body).not.toContain('private-value')
    }
    expect((await post('auth/qr/check', browser)).json().code).toBe(800)
    expect(sdk.login_qr_check).toHaveBeenCalledTimes(4)
  })

  it('keeps configured credentials out of guest status and personal calls', async () => {
    const guest = await status()
    expect(guest.json()).toEqual({ profile: null, serverConfigured: true })
    expect(guest.headers['cache-control']).toBe('no-store')
    for (const url of ['auth/user', 'discover/daily', 'discover/recent']) {
      expect((await post(url)).statusCode).toBe(401)
    }
    expect(sdk.user_account).not.toHaveBeenCalled()
    expect((await post('auth/user', {}, { cookie: 'fake' })).statusCode).toBe(400)
  })

  it('binds polling to the browser and invalidates challenges on use', async () => {
    expect((await post('auth/qr/check', {}, { key: 'qr-key' })).statusCode).toBe(400)
    expect((await post('auth/qr/check')).json()).toEqual({ code: 800 })
    expect(sdk.login_qr_check).not.toHaveBeenCalled()
    const cookies = await login()
    expect(app.accounts.pending.size).toBe(0)
    expect(sdk.user_account).toHaveBeenCalledWith({ cookie: 'private-value' })
    expect((await status(cookies)).json().profile.userid).toBe(8)
    expect((await status()).json().profile).toBeNull()
    await post('auth/logout', cookies)
    expect((await status(cookies)).json().profile).toBeNull()
    expect(app.accounts.sessions.size).toBe(0)
  })

  it('uses the server credential only for the audio URL, including when browsing anonymously', async () => {
    const cookies = await login()
    sdk.cloudsearch.mockResolvedValue(ok({ result: { songs: [song], songCount: 1 } }))
    sdk.song_detail.mockResolvedValue(ok({ songs: [song] }))
    sdk.song_url_v1.mockResolvedValue(ok({ data: [{ url: 'fixture', type: 'mp3', sensitive: 'hidden' }] }))
    sdk.lyric.mockResolvedValue(ok({}))
    sdk.recommend_songs.mockResolvedValue(ok({ data: { dailySongs: [song] } }))
    sdk.record_recent_song.mockResolvedValue(ok({ data: { list: [{ data: song }, {}] } }))
    expect((await post('search/song', cookies, { key: 'fixture', offset: 0 })).json().songs[0].title).toBe('Fixture')
    expect((await post('song/detail', cookies, { id: 7 })).json().id).toBe(7)
    expect(sdk.song_detail).toHaveBeenCalledWith({ ids: '7', cookie: 'private-value' })
    expect((await post('song/url', cookies, { id: 7 })).body).not.toContain('hidden')
    await post('song/lyric', cookies, { id: 7 })
    sdk.album.mockResolvedValue(ok({ album: song.al }))
    sdk.artists.mockResolvedValue(ok({ artist: song.ar[0] }))
    sdk.artist_album.mockResolvedValue(ok({ hotAlbums: [] }))
    for (const [session, expected] of [[cookies, 'private-value'], [{}, '']] as const) {
      for (const route of ['album', 'artist/info', 'artist/album', 'song/lyric', 'song/detail', 'song/url']) {
        expect((await post(route, session, { id: 7 })).statusCode).toBe(200)
      }
      await post('search/album', session, { key: 'Fixture' })
      for (const method of [sdk.cloudsearch, sdk.lyric, sdk.song_detail, sdk.album, sdk.artists, sdk.artist_album]) {
        expect(method.mock.lastCall![0].cookie).toBe(expected)
      }
      expect(sdk.song_url_v1.mock.lastCall![0].cookie).toBe('catalog-value')
    }
    for (const source of ['daily', 'recent']) {
      expect((await post('discover/' + source, cookies)).json().songs).toHaveLength(1)
    }
    for (const method of [sdk.recommend_songs, sdk.record_recent_song]) {
      expect(method).toHaveBeenCalledWith(expect.objectContaining({ cookie: 'private-value' }))
    }
  })

  it('expires a session and handles upstream expiry without reviving a stale profile', async () => {
    const first = await login()
    app.accounts.sessions.get(first.lf_session)!.expires = Date.now() - 1
    expect((await post('discover/daily', first)).statusCode).toBe(401)
    const second = await login()
    sdk.recommend_songs.mockResolvedValue(ok({ code: 301 }))
    expect((await post('discover/daily', second)).statusCode).toBe(401)
    expect((await status(second)).json().profile).toBeNull()
  })

  it.each([
    ['auth/user', 'user_account'],
    ['discover/daily', 'recommend_songs'],
    ['discover/recent', 'record_recent_song'],
  ] as const)('invalidates the session after an SDK rejection on %s', async (path, method) => {
    const cookies = await login()
    sdk[method].mockRejectedValueOnce({ status: 301, body: { code: 301 } })
    expect((await post(path, cookies)).statusCode).toBe(401)
    expect((await status(cookies)).json().profile).toBeNull()
  })

  it('keeps the personal session when only the catalog credential expires', async () => {
    const cookies = await login()
    sdk.song_url_v1.mockRejectedValueOnce({ status: 401, body: { code: 401 } })
    expect((await post('song/url', cookies, { id: 7 })).statusCode).toBe(502)
    expect((await status(cookies)).json().profile.userid).toBe(8)
  })

  it('does not coerce null to public visibility or unsubscribe', async () => {
    const cookies = await login()
    expect((await post('playlist/create', cookies, { name: 'test', privacy: null })).statusCode).toBe(400)
    expect((await post('playlist/subscribe', cookies, { id: 7, subscribed: null })).statusCode).toBe(400)
    expect((await post('likes/set', cookies, { id: 7, liked: null })).statusCode).toBe(400)
    for (const method of [sdk.playlist_create, sdk.playlist_subscribe, sdk.like]) expect(method).not.toHaveBeenCalled()
  })

  it('rejects cross-site and non-JSON requests before any mutation', async () => {
    const cookies = await login()
    for (const headers of [{ 'sec-fetch-site': 'cross-site' }, { 'content-type': 'text/plain' }]) {
      const result = await app.inject({ method: 'POST', url: '/api/playlist/create', cookies, headers, payload: { name: 'new' } })
      expect([403, 415]).toContain(result.statusCode)
    }
    expect(sdk.playlist_create).not.toHaveBeenCalled()
  })

  it('redacts rejected SDK payloads and disallows untrusted extra fields', async () => {
    sdk.cloudsearch.mockRejectedValue({ body: { cookie: 'private-value' }, message: 'catalog-value' })
    const result = await post('search/song', {}, { key: 'fixture' })
    expect(result.statusCode).toBe(502)
    expect(result.body).not.toMatch(/private-value|catalog-value/)
    expect((await post('song/url', {}, { id: 2, cookie: 'fake' })).statusCode).toBe(400)
    expect((await post('search', {}, { key: '   ' })).statusCode).toBe(400)
    expect((await post('file', {}, { filename: 'not-accepted' })).statusCode).toBe(400)
    expect((await post('download/music', {}, { query: { id: 1, album_img: 'not-accepted' }, options: { mode: 1 } })).statusCode).toBe(400)
    expect((await post('download/lyric')).statusCode).toBe(404)
  })
})
