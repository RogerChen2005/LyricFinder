import { buildApp } from './app'
import { PORT, HOST, loadServerCookie } from './config'

async function start() {
  const app = await buildApp({
    serverCookie: loadServerCookie(),
    secure: process.env.COOKIE_SECURE === 'true' ||
      (process.env.COOKIE_SECURE === undefined && process.env.NODE_ENV === 'production'),
    logger: true,
  })
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => { void app.close() })
  }
  await app.listen({ port: PORT, host: HOST })
}

start().catch((error) => {
  console.error('Cannot start LyricFinder:', error.message)
  process.exitCode = 1
})
