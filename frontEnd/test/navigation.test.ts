import { expect, it } from 'vitest'
import { searchTarget } from '../src/utils/navigation'

it('ignores blank input and keeps special characters in the router query', () => {
  expect(searchTarget('   ')).toBeUndefined()
  expect(searchTarget('  R&B + #1  ')).toEqual({ path: '/search/all', query: { key: 'R&B + #1' } })
})

it.each([
  ['https://music.163.com/#/artist?id=23&from=share', '/artist', '23'],
  ['https://music.163.com/playlist?id=124', '/playlist', '124'],
  ['https://y.music.163.com/m/playlist?id=9&userid=21', '/playlist', '9'],
  ['http://music.163.com/album/100/', '/album', '100'],
  ['https://y.music.163.com/album/31?from=share', '/album', '31'],
])('recognizes a shared NetEase link %s', (input, path, id) => {
  expect(searchTarget(input)).toEqual({ path, query: { id } })
})

it.each([
  'https://music.163.com.example.org/artist?id=9',
  'https://music.163.com/playlist?id=-1',
  'https://music.163.com/album?id=0',
  'https://music.163.com/#/artist?id=12a',
  'https://music.163.com/artist',
  'https://',
])('treats unsupported or malformed links as search text %s', key => {
  expect(searchTarget(key)).toEqual({ path: '/search/all', query: { key } })
})
