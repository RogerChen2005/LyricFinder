import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const fromBuild = createRequire(new URL('../build/package.json', import.meta.url))
for (const name of ['.cookie', '.env', 'cookies', 'node_modules/vitest', 'node_modules/.modules.yaml', 'node_modules/.pnpm-workspace-state-v1.json']) {
  assert(!existsSync(`build/${name}`), `Unexpected file in the production package: ${name}`)
}
fromBuild.resolve('./src/index.js')
const netease = fromBuild('./src/lib/netease.js')
for (const [name, fn] of Object.entries(netease)) {
  assert.equal(typeof fn, 'function', `Missing NetEase SDK export: ${name}`)
}
const sdk = '@mf-creations/neteasecloudmusicapi'
const requestSource = readFileSync(fromBuild.resolve(`${sdk}/util/request.js`), 'utf8')
assert.match(requestSource, /AbortSignal\.timeout\(15000\)/)
assert.match(requestSource, /await loadXeapiPublicKey\(\)/)
assert.doesNotMatch(requestSource, /xeapi_public_key/)
assert.match(readFileSync(fromBuild.resolve(`${sdk}/module/register_xeapikey.js`), 'utf8'), /AbortSignal\.timeout\(5000\)/)
assert.doesNotMatch(requestSource, /console\.log\('\[ERR\]', answer\)/)
const option = fromBuild(`${sdk}/util/option.js`)
const checkQR = fromBuild(`${sdk}/module/login_qr_check.js`)
const previous = process.env.NETEASE_COOKIE
try {
  process.env.NETEASE_COOKIE = 'unused-fixture'
  assert.equal(option({ cookie: '' }).cookie, '')
  assert.equal(option({ cookie: 'session-fixture' }).cookie, 'session-fixture')
} finally {
  if (previous === undefined) delete process.env.NETEASE_COOKIE
  else process.env.NETEASE_COOKIE = previous
}
const qr = await netease.login_qr_create({ key: 'offline', platform: 'web', qrimg: true })
assert.ok(new URL(qr.body.data.qrurl).searchParams.get('chainId'))
assert.match(qr.body.data.qrimg, /^data:image\/png;base64,/)
const authorized = await checkQR({ key: 'offline' }, async () => ({
  body: { code: 803 }, cookie: ['session=fixture', 'token=fixture'],
}))
assert.equal(authorized.body.code, 803)
assert.equal(authorized.body.cookie, 'session=fixture;token=fixture')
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
