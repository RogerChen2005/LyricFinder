import { describe, expect, it } from 'vitest'
import { activeLine, exportLyrics, parseLyrics } from '../src/utils/lrc'

describe('LRC', () => {
  it('retains the first translation, metadata and unpaired lines on either track', () => {
    const source = {
      lyric: '[ar:Test]\r\n[00:01.2]A\r\n[00:03.24]B',
      tlyric: '[00:01.200]a\n[00:11]b'
    }
    expect(exportLyrics(source, true)).toEqual(
      '[ar:Test]\n[00:01.200]A\n[00:01.200]a\n[00:03.240]B\n[00:11.000]b'
    )
    expect(exportLyrics({ lyric: source.tlyric, tlyric: source.lyric }, true)).toContain('[00:11.000]b')
    expect(exportLyrics(source, false)).toBe(source.lyric)
    expect(exportLyrics({ lyric: source.lyric }, true)).toBe(source.lyric)
  })

  it('expands multi-tag lines and groups duplicate cues, ignoring blank or malformed timestamps', () => {
    const { lines, untimed } = parseLyrics({ lyric: '\n[00:xx]invalid\n[02:01][00:00.000]A\n[00:00]B' })
    expect(untimed).toEqual(['[00:xx]invalid'])
    expect(lines).toEqual([
      { timeMs: 0, original: ['A', 'B'], translation: [] },
      { timeMs: 121000, original: ['A'], translation: [] }
    ])
    expect(exportLyrics({}, true)).toBe('')
  })

  it('selects the right cue on sub-second boundaries and backwards seeks', () => {
    const { lines } = parseLyrics({ lyric: '[00:00.01]A\n[00:00.219]B' })
    expect(activeLine(lines, 219)).toBe(1)
    expect(activeLine(lines, 218)).toBe(0)
    expect(activeLine(lines, 9)).toBe(-1)
    expect(activeLine([], 999)).toBe(-1)
  })
})
