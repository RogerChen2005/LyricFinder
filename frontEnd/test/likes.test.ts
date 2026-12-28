import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it, vi } from 'vitest'
import { useLikesStore } from '../src/stores/likes'
import { useSessionStore } from '../src/stores/session'
import api from '../src/utils/request'

vi.mock('../src/utils/request', () => ({ default: { post: vi.fn() } }))
const post = vi.mocked(api.post)
const user = { userid: 9, nickname: '', avatarUrl: '', backgroundUrl: '', signature: '', isvip: false, status: 0 }

beforeEach(() => {
  setActivePinia(createPinia())
  post.mockReset()
})

it('skips guest requests and shares a single list across tables', async () => {
  const likes = useLikesStore()
  await likes.load()
  await likes.toggle(1)
  expect(post).not.toHaveBeenCalled()
  useSessionStore().update(user)
  post.mockResolvedValue({ data: { ids: [7] } })
  await Promise.all([likes.load(), likes.load()])
  await likes.load()
  expect(post).toHaveBeenCalledTimes(1)
  expect(likes.ids.has(7)).toBe(true)
})

it('does not treat an unavailable list as empty, and permits retry', async () => {
  useSessionStore().update(user)
  const likes = useLikesStore()
  post.mockRejectedValueOnce(new Error('offline'))
  await likes.load()
  await likes.toggle(7)
  expect(post).toHaveBeenCalledTimes(1)
  expect(likes.state).toBe('error')
  post.mockResolvedValueOnce({ data: { ids: [7] } })
  await likes.load()
  expect(likes.ids.has(7)).toBe(true)
})

it('deduplicates in-flight changes per song and rolls back only the failed change', async () => {
  useSessionStore().update(user)
  const likes = useLikesStore()
  post.mockResolvedValueOnce({ data: { ids: [7] } })
  await likes.load()
  post.mockRejectedValueOnce(new Error('rejected')).mockResolvedValueOnce({ data: {} })
  const result = likes.toggle(7)
  expect(likes.ids.has(7)).toBe(false)
  const duplicate = likes.toggle(7)
  await Promise.all([expect(result).rejects.toThrow('rejected'), duplicate, likes.toggle(8)])
  expect(post).toHaveBeenCalledTimes(3)
  expect(likes.ids.has(7)).toBe(true)
  expect(likes.ids.has(8)).toBe(true)
  expect(likes.pending.size).toBe(0)
})

it('clears data at account changes and ignores late reads and writes', async () => {
  const session = useSessionStore()
  session.update(user)
  const likes = useLikesStore()
  post.mockResolvedValueOnce({ data: { ids: [7] } })
  await likes.load()
  post.mockRejectedValueOnce(new Error('late'))
  const first = likes.toggle(7)
  session.update({ ...user, userid: 10 })
  expect(likes.pending.size).toBe(0)
  post.mockResolvedValueOnce({ data: { ids: [8] } })
  const second = likes.load()
  session.update(null)
  await Promise.all([first, second])
  expect(likes.ids.size).toBe(0)
  expect(likes.state).toBe('idle')
})
