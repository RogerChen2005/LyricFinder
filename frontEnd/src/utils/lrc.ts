export interface Lyrics {
  lyric?: string
  tlyric?: string
}

export interface LyricLine {
  timeMs: number
  original: string[]
  translation: string[]
}

const timestamp = /^\[(\d{1,6}):([0-5]\d)(?:[.:](\d{1,3}))?\]/

// Multiple time tags repeat the same line. Group by integer milliseconds so
// [00:01.2] and [00:01.200] share a cue without rounding or losing either text.
export function parseLyrics({ lyric, tlyric }: Lyrics) {
  const cues = new Map<number, LyricLine>()
  const untimed: string[] = []

  function parse(source: string, track: 'original' | 'translation') {
    for (const raw of source.split(/\r\n?|\n/)) {
      let text = raw.trimStart()
      const times: number[] = []
      let match: RegExpExecArray | null
      while ((match = timestamp.exec(text))) {
        const [, minutes, seconds, fraction = ''] = match
        times.push((Number(minutes) * 60 + Number(seconds)) * 1000 + Number(fraction.padEnd(3, '0')))
        text = text.slice(match[0].length)
      }
      if (!times.length && text) untimed.push(raw)
      for (const timeMs of times) {
        let cue = cues.get(timeMs)
        if (!cue) {
          cue = { timeMs, original: [], translation: [] }
          cues.set(timeMs, cue)
        }
        cue[track].push(text)
      }
    }
  }

  if (lyric) parse(lyric, 'original')
  if (tlyric) parse(tlyric, 'translation')
  return { untimed, lines: [...cues.values()].sort((a, b) => a.timeMs - b.timeMs) }
}

export function exportLyrics(source: Lyrics, translate: boolean): string {
  if (!translate || !source.tlyric?.trim()) return source.lyric ?? ''
  const { lines, untimed } = parseLyrics(source)
  const output = [...untimed]
  for (const line of lines) {
    const minutes = String(Math.floor(line.timeMs / 60000)).padStart(2, '0')
    const seconds = String(Math.floor(line.timeMs / 1000) % 60).padStart(2, '0')
    const fraction = String(line.timeMs % 1000).padStart(3, '0')
    const tag = '[' + minutes + ':' + seconds + '.' + fraction + ']'
    for (const text of [...line.original, ...line.translation]) output.push(tag + text)
  }
  return output.join('\n')
}

// Topmost cue at or before the playback time. Seeking backwards is supported.
export function activeLine(lines: LyricLine[], positionMs: number): number {
  let start = 0
  let end = lines.length
  while (start < end) {
    const mid = Math.floor((start + end) / 2)
    if (lines[mid].timeMs <= positionMs) start = mid + 1
    else end = mid
  }
  return start - 1
}
