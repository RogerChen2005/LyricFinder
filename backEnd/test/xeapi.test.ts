import { createRequire } from 'node:module'
import { expect, it, vi } from 'vitest'

// Exercise the installed CommonJS SDK, stopping before encryption or HTTP.
const load = createRequire(import.meta.url)
const sdk = '@mf-creations/neteasecloudmusicapi'
const { song_url_v1 } = load(sdk)

it('shares pending registration, retries after failure and keeps account cookies out of registration', async () => {
  const registration = vi.spyOn(load(`${sdk}/util/xeapiKey`), 'getXeapiPublicKey')
    .mockRejectedValueOnce(new Error('registration unavailable'))
    .mockImplementation(async (_, deviceId) => ({ deviceId }))
  const stop = new Error('offline test')
  const encode = vi.spyOn(load(`${sdk}/util/crypto`), 'xeapi').mockImplementation(() => { throw stop })
  const play = (cookie = '') => song_url_v1({ id: 7, level: 'exhigh', cookie })

  try {
    await Promise.all([
      expect(play('MUSIC_U=one')).rejects.toThrow('registration unavailable'),
      expect(play('MUSIC_U=two')).rejects.toThrow('registration unavailable'),
    ])
    expect(registration).toHaveBeenCalledTimes(1)
    expect(encode).not.toHaveBeenCalled()

    await expect(play()).rejects.toBe(stop)
    await expect(play('deviceId=personal')).rejects.toBe(stop)
    expect(registration).toHaveBeenCalledTimes(2)
    for (const args of registration.mock.calls) {
      expect(args).toEqual([{}, expect.stringMatching(/.+/)])
    }
    const deviceId = registration.mock.calls[1][1]
    expect(encode.mock.calls[0][2]).toMatchObject({ deviceId, publicKeyState: { deviceId } })
    expect(encode.mock.calls[1][2]).toMatchObject({ deviceId: 'personal' })
  } finally {
    vi.restoreAllMocks()
  }
})
