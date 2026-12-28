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
