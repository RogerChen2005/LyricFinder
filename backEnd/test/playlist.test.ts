import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app'

const sdk = vi.hoisted(() => ({
  user_playlist: vi.fn(), playlist_detail: vi.fn(), playlist_track_all: vi.fn(),
  playlist_create: vi.fn(), playlist_name_update: vi.fn(), playlist_delete: vi.fn(),
  playlist_tracks: vi.fn(), playlist_subscribe: vi.fn(),
}))
vi.mock('@neteasecloudmusicapienhanced/api', () => sdk)

let app: Awaited<ReturnType<typeof buildApp>>
const mine = { id: 7, name: '我的歌单', userId: 100, trackCount: 31, specialType: 0 }
const other = { ...mine, id: 8, userId: 200, subscribed: true }
const ok = (data = {}) => ({ status: 200, body: { code: 200, ...data }, cookie: ['private'] })

beforeAll(async () => {
  app = await buildApp({ serverCookie: 'operator' })
})
afterAll(async () => { await app.close() })
beforeEach(() => {
  const profile = {
    userid: 100, nickname: 'test', avatarUrl: '', backgroundUrl: '', signature: '', isvip: false, status: 0,
  }
  app.accounts.sessions.set('tester', {
    userId: profile.userid, cookie: 'personal', expires: Date.now() + 60000, profile,
  })
  vi.resetAllMocks()
  sdk.playlist_detail.mockResolvedValue(ok({ playlist: mine }))
})

function post(path: string, payload: object, loggedIn = true) {
  return app.inject({
    method: 'POST', url: '/api/playlist' + path, payload,
    cookies: loggedIn ? { lf_session: 'tester' } : {},
  })
}

describe('playlist session boundary', () => {
  it.each([
    ['', {}], ['/create', { name: '新歌单' }], ['/rename', { id: 7, name: '更改' }],
    ['/delete', { id: 7 }], ['/track', { id: 7, songId: 30, op: 'remove' }],
    ['/subscribe', { id: 8, subscribed: false }],
  ] as const)('requires a personal session for /playlist%s', async (path, payload) => {
    expect((await post(path, payload, false)).statusCode).toBe(401)
    for (const method of Object.values(sdk)) expect(method).not.toHaveBeenCalled()
  })

  it.each([
    ['', { uid: 100 }], ['/detail', { id: 7, cookie: 'other' }], ['/song', { id: 7, offset: -1 }],
    ['/create', { name: '   ' }], ['/create', { name: 'x', privacy: 42 }],
    ['/delete', { id: 0 }], ['/track', { id: 7, songId: 1, op: 'update' }],
    ['/rename', { id: 7, name: 'x', userId: 100 }], ['/subscribe', { id: 8 }],
  ] as const)('rejects invalid bodies at /playlist%s', async (path, payload) => {
    expect((await post(path, payload)).statusCode).toBe(400)
    for (const method of Object.values(sdk)) expect(method).not.toHaveBeenCalled()
  })

  it('never uses the catalog cookie on public reads', async () => {
    sdk.playlist_track_all.mockResolvedValue(ok({ songs: [
      { id: 1, name: '测试曲目', ar: [{ id: 2, name: '测试' }], al: { id: 3, name: '测试专辑' } },
    ] }))
    const detail = await post('/detail', { id: 7 }, false)
    expect(detail.json()).toMatchObject({ owned: false, count: 31 })
    expect(sdk.playlist_detail).toHaveBeenCalledWith({ id: 7, cookie: '' })
    const list = await post('/song', { id: 7, offset: 30 }, false)
    expect(list.json().songs[0]).toMatchObject({ title: '测试曲目', album: { id: 3 } })
    expect(sdk.playlist_track_all).toHaveBeenCalledWith({ id: 7, cookie: '', offset: 30, limit: 30 })
  })

  it('paginates, deduplicates and classifies the current user’s playlists', async () => {
    sdk.user_playlist.mockResolvedValueOnce(ok({ playlist: [mine], more: true }))
      .mockResolvedValueOnce(ok({ playlist: [mine, other], more: false }))
    const result = await post('', {})
    expect(result.json().list).toMatchObject([
      { id: 7, owned: true, special: false }, { id: 8, owned: false, subscribed: true },
    ])
    expect(sdk.user_playlist).toHaveBeenLastCalledWith({ uid: 100, cookie: 'personal', offset: 100, limit: 100 })
    expect(result.body).not.toContain('private')
  })

  it('stops if pagination makes no progress', async () => {
    sdk.user_playlist.mockResolvedValue(ok({ playlist: [mine], more: true }))
    expect((await post('', {})).statusCode).toBe(502)
    expect(sdk.user_playlist).toHaveBeenCalledTimes(2)
  })
})

describe('playlist writes', () => {
  it('creates private playlists by default and permits explicit public visibility', async () => {
    sdk.playlist_create.mockResolvedValue(ok({ playlist: mine }))
    expect((await post('/create', { name: ' 测试 ' })).json()).toEqual({ id: 7 })
    expect(sdk.playlist_create).toHaveBeenCalledWith({ name: '测试', privacy: 10, cookie: 'personal' })
    await post('/create', { name: '公开', privacy: 0 })
    expect(sdk.playlist_create).toHaveBeenLastCalledWith({ name: '公开', privacy: 0, cookie: 'personal' })
  })

  it('renames and deletes after checking ownership with the same session', async () => {
    sdk.playlist_name_update.mockResolvedValue(ok())
    sdk.playlist_delete.mockResolvedValue(ok())
    expect((await post('/rename', { id: 7, name: '  新名称 ' })).json()).toEqual({ ok: true })
    expect((await post('/delete', { id: 7 })).json()).toEqual({ ok: true })
    expect(sdk.playlist_detail).toHaveBeenCalledTimes(2)
    expect(sdk.playlist_detail).toHaveBeenCalledWith({ id: 7, cookie: 'personal' })
    expect(sdk.playlist_name_update).toHaveBeenCalledWith({ id: 7, name: '新名称', cookie: 'personal' })
    expect(sdk.playlist_delete).toHaveBeenCalledWith({ id: 7, cookie: 'personal' })
  })

  it.each([other, { ...mine, specialType: 5 }])('blocks edits to protected playlists', async playlist => {
    sdk.playlist_detail.mockResolvedValue(ok({ playlist }))
    const id = playlist.id
    expect((await post('/rename', { id, name: '名称' })).statusCode).toBe(403)
    expect((await post('/delete', { id })).statusCode).toBe(403)
    expect((await post('/track', { id, songId: 1, op: 'remove' })).statusCode).toBe(403)
    expect(sdk.playlist_name_update).not.toHaveBeenCalled()
    expect(sdk.playlist_tracks).not.toHaveBeenCalled()
    expect(sdk.playlist_delete).not.toHaveBeenCalled()
  })

  it('refuses to use metadata for another playlist', async () => {
    expect((await post('/delete', { id: 8 })).statusCode).toBe(502)
    expect(sdk.playlist_delete).not.toHaveBeenCalled()
  })

  it('maps track changes and checks both nested and direct SDK responses', async () => {
    sdk.playlist_tracks.mockResolvedValueOnce({ status: 200, body: ok() }).mockResolvedValueOnce(ok())
    for (const op of ['add', 'remove']) {
      const reply = await post('/track', { id: 7, op, songId: 42 })
      expect(reply.json()).toEqual({ ok: true })
      expect(sdk.playlist_tracks).toHaveBeenLastCalledWith({
        pid: 7, op: op === 'add' ? 'add' : 'del', tracks: '42', cookie: 'personal',
      })
    }
  })

  it('does not report success or expose credentials on upstream rejection', async () => {
    sdk.playlist_tracks.mockResolvedValue({ status: 200, body: ok({ code: 403 }) })
    const reply = await post('/track', { id: 7, songId: 42, op: 'add' })
    expect(reply.statusCode).toBe(403)
    expect(reply.body).not.toContain('private')
    sdk.playlist_delete.mockRejectedValue({ status: 301, body: { code: 301, msg: 'private' } })
    const denied = await post('/delete', { id: 7 })
    expect(denied.statusCode).toBe(401)
    expect(denied.body).not.toContain('private')
    expect(app.accounts.sessions.has('tester')).toBe(false)
  })

  it('subscribes and unsubscribes only to other users’ playlists', async () => {
    expect((await post('/subscribe', { id: 7, subscribed: true })).statusCode).toBe(403)
    expect(sdk.playlist_subscribe).not.toHaveBeenCalled()
    sdk.playlist_detail.mockResolvedValue(ok({ playlist: other }))
    sdk.playlist_subscribe.mockResolvedValue(ok())
    for (const subscribed of [false, true]) {
      expect((await post('/subscribe', { id: 8, subscribed })).json()).toEqual({ ok: true })
      expect(sdk.playlist_subscribe).toHaveBeenLastCalledWith({
        id: 8, t: subscribed ? 1 : 0, cookie: 'personal',
      })
    }
  })
})
