import { expect, it } from 'vitest'
import { h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import AppIcon from '../src/components/AppIcon'

it.each([
  'home', 'library', 'user', 'search', 'list-ul', 'wrench', 'info-circle', 'music', 'edit',
  'playlist', 'next', 'previous', 'play', 'pause', 'repeat', 'once', 'shuffle',
  'list-plus', 'download', 'x', 'disc', 'volume', 'muted', 'expand', 'down', 'heart', 'refresh', 'right-arrow-alt', 'dots-horizontal-rounded', 'add-to-queue',
])('renders the %s glyph as an inline path', async name => {
  const markup = await renderToString(h(AppIcon, { name }))
  expect(markup).toContain('lucide')
  expect(markup).toMatch(/<(path|line|rect|circle|polygon|polyline) /)
  expect(markup).toContain('aria-hidden="true"')
})
