import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadServerCookie } from '../src/config'

describe('catalog credentials at startup', () => {
  it('ignores server configuration for local apps, even in production builds', () => {
    const local = { LYRICFINDER_TARGET: 'local', NODE_ENV: 'production' }
    expect(loadServerCookie({ ...local, NCM_COOKIE: 'operator' })).toBe('')
    expect(loadServerCookie({ ...local, NCM_COOKIE_FILE: '/does/not/exist' })).toBe('')
  })

  it('rejects invalid targets and missing server credentials before serving requests', () => {
    expect(() => loadServerCookie({ LYRICFINDER_TARGET: 'locla', NCM_COOKIE: 'operator' }))
      .toThrow('LYRICFINDER_TARGET must be local or server')
    expect(() => loadServerCookie({ LYRICFINDER_TARGET: 'server', NCM_COOKIE: '  ' }))
      .toThrow('NCM_COOKIE or NCM_COOKIE_FILE')
  })

  it.each([undefined, 'server'])('prefers the environment over a selected file with target %s', target => {
    const folder = mkdtempSync(join(tmpdir(), 'lf-config-'))
    const file = join(folder, 'fixture')
    const env = { LYRICFINDER_TARGET: target, NCM_COOKIE_FILE: file }
    try {
      expect(loadServerCookie({ ...env, NCM_COOKIE: ' operator ' })).toBe('operator')
      expect(() => loadServerCookie(env)).toThrow()
      writeFileSync(file, '  ')
      expect(() => loadServerCookie(env)).toThrow('NCM_COOKIE_FILE is empty')
      writeFileSync(file, ' file-value\n')
      expect(loadServerCookie(env)).toBe('file-value')
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })
})
