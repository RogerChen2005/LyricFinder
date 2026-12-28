export interface AppSettings {
  mode: number
  lyric: boolean
  tlyric: boolean
  quality: string
  level: string
}

const defaultSettings: AppSettings = { mode: 0, lyric: true, tlyric: true, quality: 'exhigh', level: 'exhigh' }
const levels = new Set(['standard', 'exhigh', 'lossless', 'hires', 'jyeffect', 'jymaster', 'sky'])

export function loadSettings(): AppSettings {
  const settings = { ...defaultSettings }
  try {
    const saved: Partial<AppSettings> | null = JSON.parse(localStorage.getItem('settings') ?? 'null')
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
