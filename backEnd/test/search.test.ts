import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app'

const cloudsearch = vi.hoisted(() => vi.fn())
vi.mock('../src/lib/netease', () => ({ cloudsearch }))

const artist = { id: 1, name: 'Artist', img1v1Url: 'portrait' }
const album = { id: 2, name: 'Album', picUrl: 'art', artist, size: 7 }
const song = { id: 3, name: 'Track', ar: [artist], al: album }
const playlist = { id: 4, name: 'List', creator: { nickname: 'User' }, coverImgUrl: 'cover', trackCount: 12 }
const results: Record<number, object> = {
  1: { songs: [song], songCount: 100 },
  10: { albums: [album], albumCount: 80 },
  100: { artists: [artist], artistCount: 60 },
  1000: { playlists: [playlist], playlistCount: 40 },
}

let app: Awaited<ReturnType<typeof buildApp>>
beforeAll(async () => {
  app = await buildApp({ serverCookie: 'server-audio' })
  app.accounts.sessions.set('listener', {
    userId: 8, cookie: 'personal', expires: Date.now() + 3600000,
    profile: { userid: 8, nickname: 'test', avatarUrl: '', backgroundUrl: '', signature: '', isvip: false, status: 0 },
  })
})
afterAll(async () => { await app.close() })
beforeEach(() => {
  cloudsearch.mockReset().mockImplementation(async ({ type }) => ({ body: { code: 200, result: results[type] } }))
})

function search(path = '', offset = 0, loggedIn = false) {
  return app.inject({
    method: 'POST', url: '/api/search' + path,
    payload: { key: '  来世 浅水ShallowEnd  ', offset },
    cookies: loggedIn ? { lf_session: 'listener' } : {},
  })
}

it.each([
  ['/song', 1, 'songs', 100], ['/album', 10, 'albums', 80],
  ['/artist', 100, 'artists', 60], ['/list', 1000, 'lists', 40],
] as const)('paginates %s through cloudsearch without using server credentials', async (path, type, key, count) => {
  const reply = await search(path, 30)
  expect(reply.statusCode).toBe(200)
  expect(cloudsearch).toHaveBeenCalledExactlyOnceWith({
    keywords: '来世 浅水ShallowEnd', type, offset: 30, limit: 30, cookie: '',
  })
  expect(reply.json().count).toBe(count)
  expect(reply.json()[key]).toHaveLength(1)
})

it('builds the combined view from four bounded searches with the same user session', async () => {
  const reply = await search('', 0, true)
  expect(cloudsearch).toHaveBeenCalledTimes(4)
  for (const type of [1, 10, 100, 1000]) {
    expect(cloudsearch).toHaveBeenCalledWith({ type, keywords: '来世 浅水ShallowEnd', limit: 5, offset: 0, cookie: 'personal' })
  }
  expect(reply.json()).toEqual({
    songs: [{ id: 3, title: 'Track', artists: [{ id: 1, name: 'Artist' }], album: { id: 2, name: 'Album', cover: 'art' } }],
    albums: [{ id: 2, name: 'Album', artist: 'Artist', cover_img: 'art', count: 7 }],
    artists: [{ id: 1, name: 'Artist', img: 'portrait' }],
    lists: [{ id: 4, name: 'List', creator: 'User', cover_img: 'cover', count: 12 }],
    moreText: { song: '更多单曲', album: '更多专辑', artist: '更多歌手', list: '更多歌单' },
  })
})

it('retains available categories on partial failure and distinguishes outages from empty matches', async () => {
  cloudsearch.mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce({ body: { code: 503 } })
  const partial = await search()
  expect(partial.statusCode).toBe(200)
  expect(partial.json()).toMatchObject({ songs: [], albums: [], artists: [{ id: 1 }], lists: [{ id: 4 }] })
  cloudsearch.mockResolvedValue({ body: { code: 200, result: {} } })
  expect((await search()).statusCode).toBe(200)
  cloudsearch.mockRejectedValue(new Error('timeout'))
  expect((await search()).statusCode).toBe(502)
})
