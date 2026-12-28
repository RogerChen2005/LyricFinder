import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const fromBuild = createRequire(new URL('../build/package.json', import.meta.url))
for (const name of ['.cookie', '.env', 'cookies', 'node_modules/vitest', 'node_modules/.modules.yaml', 'node_modules/.pnpm-workspace-state-v1.json']) {
  assert(!existsSync(`build/${name}`), `Unexpected file in the production package: ${name}`)
}
fromBuild.resolve('./src/index.js')
const sdk = fromBuild.resolve('@neteasecloudmusicapienhanced/api/util/request.js')
const requestSource = readFileSync(sdk, 'utf8')
assert.match(requestSource, /AbortSignal\.timeout\(15000\)/)
assert.doesNotMatch(requestSource, /console\.log\('\[ERR\]', answer\)/)
const option = fromBuild('@neteasecloudmusicapienhanced/api/util/option.js')
const createQR = fromBuild('@neteasecloudmusicapienhanced/api/module/login_qr_create.js')
const checkQR = fromBuild('@neteasecloudmusicapienhanced/api/module/login_qr_check.js')
const previous = process.env.NETEASE_COOKIE
try {
  process.env.NETEASE_COOKIE = 'unused-fixture'
  assert.equal(option({ cookie: '' }).cookie, '')
  assert.equal(option({ cookie: 'session-fixture' }).cookie, 'session-fixture')
} finally {
  if (previous === undefined) delete process.env.NETEASE_COOKIE
  else process.env.NETEASE_COOKIE = previous
}
const qr = await createQR({ key: 'offline', platform: 'web', qrimg: true })
assert.ok(new URL(qr.body.data.qrurl).searchParams.get('chainId'))
assert.match(qr.body.data.qrimg, /^data:image\/png;base64,/)
const failedPoll = await checkQR({ key: 'offline' }, async () => { throw new Error('offline') })
assert.deepEqual(failedPoll.cookie, [])

const { buildApp } = fromBuild('./src/app.js')
const app = await buildApp()
try {
  const health = await app.inject({ method: 'GET', url: '/api/health' })
  assert.equal(health.statusCode, 200)
  assert.equal(health.json().ok, true)

  const page = await app.inject({ method: 'GET', url: '/' })
  assert.equal(page.statusCode, 200)
  assert.match(page.body, /id="app"/)
} finally {
  await app.close()
}
