import { expect, it } from 'vitest'
import { h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import BoxIcon from '../src/components/BoxIcon'

it.each([
  ['home', 'regular'],
  ['playlist', 'regular'],
  ['repeat', 'solid'],
  ['shuffle', 'solid'],
])('renders the %s icon from the local SVG bundle', async (name, type) => {
  const markup = await renderToString(h(BoxIcon, { name, type }))
  expect(markup).toContain('mask:')
  expect(markup).toContain('data:image/svg+xml')
})
