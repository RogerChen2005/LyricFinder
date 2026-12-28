import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const PORT = Number(process.env.PORT ?? 3030)
export const HOST = process.env.HOST || '127.0.0.1'

// Read once at startup. Explicit configuration errors should stop deployment.
export function loadServerCookie(env = process.env): string {
  if (env.NCM_COOKIE?.trim()) return env.NCM_COOKIE.trim()
  if (env.NCM_COOKIE_FILE) {
    const value = fs.readFileSync(env.NCM_COOKIE_FILE, 'utf8').trim()
    if (!value) throw new Error('NCM_COOKIE_FILE is empty')
    return value
  }
  const legacy = env.NODE_ENV === 'production'
    ? path.join(os.homedir(), '.cookie')
    : path.resolve(process.cwd(), 'cookies/cookie.txt')
  return fs.existsSync(legacy) ? fs.readFileSync(legacy, 'utf8').trim() : ''
}
