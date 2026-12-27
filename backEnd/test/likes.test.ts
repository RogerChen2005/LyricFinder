import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app'

const sdk = vi.hoisted(() => ({ like: vi.fn(), likelist: vi.fn() }))
vi.mock('@neteasecloudmusicapienhanced/api', () => sdk)
let app: Awaited<ReturnType<typeof buildApp>>

beforeAll(async () => {
  app = await buildApp({ serverCookie: 'operator' })
})
beforeEach(() => {
  vi.resetAllMocks()
  app.accounts.sessions.set('test', {
    userId: 7, cookie: 'personal', expires: Date.now() + 60000,
    profile: { userid: 7, nickname: 'test', avatarUrl: '', backgroundUrl: '', signature: '', isvip: false, status: 0 },
  })
})
afterAll(async () => { await app.close() })

function post(path: string, payload: object, loggedIn = true) {
  return app.inject({
    method: 'POST', url: '/api/likes' + path, payload,
    cookies: loggedIn ? { lf_session: 'test' } : {},
  })
}

it('never uses the operator session or client credentials for likes', async () => {
  expect((await post('', {}, false)).statusCode).toBe(401)
  expect((await post('/set', { id: 8, liked: true }, false)).statusCode).toBe(401)
  expect((await post('', { uid: 7 })).statusCode).toBe(400)
  expect((await post('/set', { id: 8, liked: true, cookie: 'other' })).statusCode).toBe(400)
  expect((await post('/set', { id: 8 })).statusCode).toBe(400)
  expect((await post('/set', { id: -1, liked: false })).statusCode).toBe(400)
  expect(sdk.like).not.toHaveBeenCalled()
  expect(sdk.likelist).not.toHaveBeenCalled()
})

it('uses the session user and exposes only song IDs', async () => {
  sdk.likelist.mockResolvedValue({ status: 200, body: { code: 200, ids: [8, 9], cookie: 'private' } })
  expect((await post('', {})).json()).toEqual({ ids: [8, 9] })
  expect(sdk.likelist).toHaveBeenCalledWith({ uid: 7, cookie: 'personal' })
})

it.each([true, false])('passes the SDK a string for liked=%s', async liked => {
  sdk.like.mockResolvedValue({ status: 200, body: { code: 200, cookie: 'private' } })
  expect((await post('/set', { id: 8, liked })).json()).toEqual({ id: 8, liked })
  expect(sdk.like).toHaveBeenCalledWith({ id: 8, like: String(liked), cookie: 'personal' })
})

it('rejects malformed lists and failed writes even when wrapped in success status', async () => {
  sdk.likelist.mockResolvedValue({ status: 200, body: { code: 200, ids: [null] } })
  expect((await post('', {})).statusCode).toBe(502)
  sdk.like.mockResolvedValue({ status: 200, body: { code: 403, msg: 'private' } })
  const result = await post('/set', { id: 8, liked: true })
  expect(result.statusCode).toBe(403)
  expect(result.body).not.toContain('private')
})
