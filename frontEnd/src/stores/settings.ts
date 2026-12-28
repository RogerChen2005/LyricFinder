export interface AppSettings {
  background: string
  mode: number
  lyric: boolean
  tlyric: boolean
  quality: string
  level: string
}

export const backgrounds = [
  { label: '石墨', color: '#797b80' },
  { label: '深海', color: '#2b8fd8' },
  { label: '松林', color: '#319c7e' },
  { label: '暮紫', color: '#986cd8' },
  { label: '赤陶', color: '#ca7051' },
] as const

const defaultSettings: AppSettings = { background: backgrounds[0].color, mode: 0, lyric: true, tlyric: true, quality: 'exhigh', level: 'exhigh' }
const levels = new Set(['standard', 'exhigh', 'lossless', 'hires', 'jyeffect', 'jymaster', 'sky'])

export function loadSettings(): AppSettings {
  const settings = { ...defaultSettings }
  try {
    const saved: Partial<AppSettings> | null = JSON.parse(localStorage.getItem('settings') ?? 'null')
    if (saved?.background === 'system' ||
        (typeof saved?.background === 'string' && /^#[0-9a-f]{6}$/i.test(saved.background))) {
      settings.background = saved.background
    }
    if (saved?.mode === 0 || saved?.mode === 1) settings.mode = saved.mode
    if (typeof saved?.lyric === 'boolean') settings.lyric = saved.lyric
    if (typeof saved?.tlyric === 'boolean') settings.tlyric = saved.tlyric
    if (saved?.quality && levels.has(saved.quality)) settings.quality = saved.quality
    if (saved?.level && levels.has(saved.level)) settings.level = saved.level
  } catch {
    // Restricted storage and malformed settings leave the defaults intact.
  }
  return settings
}
