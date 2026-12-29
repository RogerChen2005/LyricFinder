import { computed, ref, shallowRef } from 'vue'
import { defineStore } from 'pinia'
import { usePlayerStore, type PlaylistItem } from './player'
import { canRead, matchFolder, temporaryFiles } from '@/local/sources'
import { deleteFolder, readFolders, readPreferences, saveFolder, savePreferences, StalePreferencesError } from '@/local/database'
import type { LibraryRoot, Listening, LocalList, LocalSource, LocalTrack } from '@/local/types'
import type { Preset } from '@/local/filters'

function identifier() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
}

export const useLocalLibrary = defineStore('local-library', () => {
  // Keep file system handles, File objects and potentially large indexes out of Vue's deep proxies.
  const roots = shallowRef<LibraryRoot[]>([])
  const tracks = computed(() => roots.value.flatMap(root => root.tracks))
  const byKey = computed(() => new Map(tracks.value.map(track => [track.key, track])))
  const byId = computed(() => new Map(roots.value.map(root => [root.id, root])))
  const favorites = shallowRef(new Set<string>())
  const history = shallowRef<Record<string, Listening>>({})
  const lists = shallowRef<LocalList[]>([])
  const presets = shallowRef<Preset[]>([])
  const locked = ref(new Set<string>())
  const temporary = ref(new Set<string>())
  const query = ref('')
  const ready = ref(false)
  const problem = ref('')
  const warning = ref('')
  const progress = shallowRef<{ name: string; done: number; total: number }>()
  const scanning = computed(() => !!progress.value)
  let controller: AbortController | undefined
  let restoring: Promise<void> | undefined
  let revision = 0

  // Preserve stable negative queue IDs across refreshes without hashing paths
  // or adding browser-only IDs to the shared API contracts.
  const ids = new Map<string, number>()
  let nextId = -1
  function asSong(track: LocalTrack): PlaylistItem {
    if (!ids.has(track.key)) ids.set(track.key, nextId--)
    return {
      id: ids.get(track.key)!, localKey: track.key, title: track.title,
      artists: [{ id: 0, name: track.artist || '未知歌手' }],
      album: { id: 0, name: track.album },
    }
  }

  function restore() {
    return restoring ??= (async () => {
      try {
        const [saved, prefs] = await Promise.all([readFolders(), readPreferences()])
        const entries = saved.filter(root => !(root.source instanceof Map) && root.source?.kind === 'directory')
        await Promise.all(entries.map(async root => {
          if (!await canRead(root.source).catch(() => false)) locked.value.add(root.id)
        }))
        roots.value = entries.sort((a, b) => a.scannedAt - b.scannedAt)
        if (prefs) {
          revision = prefs.revision ?? 0
          presets.value = prefs.presets ?? []
          favorites.value = new Set(prefs.favorites.filter(key => byKey.value.has(key)))
          history.value = Object.fromEntries(Object.entries(prefs.history).filter(([key]) => byKey.value.has(key)))
          lists.value = prefs.lists.map(list => ({ ...list, keys: list.keys.filter(key => byKey.value.has(key)) }))
        }
      } catch {
        warning.value = '无法打开本地索引，新增内容可能仅在本次打开时有效。'
      } finally {
        ready.value = true
      }
    })()
  }

  let pending = Promise.resolve()
  function persist() {
    const durable = (key: string) => {
      const track = byKey.value.get(key)
      return !!track && !temporary.value.has(track.rootId)
    }
    const data = {
      presets: presets.value,
      favorites: [...favorites.value].filter(durable),
      history: Object.fromEntries(Object.entries(history.value).filter(([key]) => durable(key))),
      lists: lists.value.map(list => ({ ...list, keys: list.keys.filter(durable) })),
    }
    pending = pending.then(async () => {
      await savePreferences(data, revision)
      revision++
    }).catch(error => {
      warning.value = error instanceof StalePreferencesError ? error.message : '无法保存本地收藏、歌单和播放记录，请检查浏览器存储空间。'
    })
    return pending
  }

  function isFavorite(key: string) { return favorites.value.has(key) }
  function savePreset({ name, criteria, query }: Preset) {
    const copy = { name, query, criteria: { ...criteria, rules: criteria.rules.map(rule => ({ ...rule })) } }
    presets.value = [copy, ...presets.value.filter(preset => preset.name !== name)]
    return persist()
  }
  function forgetPreset(name: string) {
    presets.value = presets.value.filter(preset => preset.name !== name)
    return persist()
  }
  function toggleFavorite(key: string) {
    if (!byKey.value.has(key)) return
    const next = new Set(favorites.value)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    favorites.value = next
    void persist()
  }

  function played(key: string) {
    if (!byKey.value.has(key)) return
    const previous = history.value[key]
    history.value = { ...history.value, [key]: { count: (previous?.count ?? 0) + 1, last: Date.now() } }
    void persist()
  }

  function clearHistory() {
    history.value = {}
    void persist()
  }

  function saveList(name: string, keys: string[], id = identifier()) {
    const updated = { id, name: name.trim(), keys: [...new Set(keys.filter(key => byKey.value.has(key)))] }
    if (!updated.name) return
    lists.value = lists.value.some(list => list.id === id)
      ? lists.value.map(list => list.id === id ? updated : list)
      : [updated, ...lists.value]
    void persist()
    return id
  }

  function deleteList(id: string) {
    lists.value = lists.value.filter(list => list.id !== id)
    void persist()
  }

  function reconcile() {
    const has = (key: string) => byKey.value.has(key)
    const player = usePlayerStore()
    const queued = player.playlist.flatMap(song => {
      const track = song.localKey && byKey.value.get(song.localKey)
      return track ? [asSong(track)] : []
    })
    player.syncLocal(queued)
    for (const key of ids.keys()) if (!has(key)) ids.delete(key)
    if ([...favorites.value, ...Object.keys(history.value)].every(has)
      && lists.value.every(list => list.keys.every(has))) return
    favorites.value = new Set([...favorites.value].filter(has))
    history.value = Object.fromEntries(Object.entries(history.value).filter(([key]) => has(key)))
    lists.value = lists.value.map(list => ({ ...list, keys: list.keys.filter(has) }))
    return persist()
  }

  async function remove(id: string) {
    if (scanning.value) return
    const root = byId.value.get(id)
    if (!root) return
    if (!(root.source instanceof Map)) {
      try { await deleteFolder(id) } catch {
        if (!temporary.value.has(id)) {
          problem.value = '无法移除本地索引，请检查浏览器存储权限后重试'
          return
        }
      }
    }
    roots.value = roots.value.filter(row => row.id !== id)
    locked.value.delete(id)
    temporary.value.delete(id)
    await reconcile()
  }

  function cancel() { controller?.abort() }

  async function scan(source: LocalSource, name: string, existing?: string, prompt = true) {
    if (scanning.value) return
    problem.value = ''
    controller = new AbortController()
    const { signal } = controller
    progress.value = { name, done: 0, total: 0 }
    let id = existing
    try {
      // Trigger any prompt before other asynchronous work consumes the click.
      if (!await canRead(source, prompt)) {
        if (id) locked.value.add(id)
        throw new Error('未获得读取权限，请在文件夹管理中重新授权')
      }
      if (!id && !(source instanceof Map)) id = await matchFolder(source, roots.value)
      id ??= identifier()
      const previous = byId.value.get(id)
      const { scanLibrary } = await import('@/local/scan')
      signal.throwIfAborted()
      const result = await scanLibrary(id, source, previous?.tracks || [], signal, (done, total) => {
        if (!signal.aborted) progress.value = { name, done, total }
      })
      signal.throwIfAborted()
      if (!result.tracks.length && (!previous || result.skipped)) {
        throw new Error(result.skipped ? '无法读取所选音频，请检查文件格式' : '未找到支持的音频，请选择其他文件或文件夹')
      }
      const scannedAt = Date.now()
      const entries = result.tracks.map(track => ({
        ...track, added: byKey.value.get(track.key)?.added ?? scannedAt,
      }))
      const root = { id, source, name, tracks: entries, scannedAt, skipped: result.skipped }
      // Publishing the new snapshot is atomic from the player's perspective.
      controller = undefined
      if (source instanceof Map) temporary.value.add(id)
      else {
        try {
          await saveFolder(root)
          temporary.value.delete(id)
        } catch {
          if (previous && !temporary.value.has(id)) {
            problem.value = '无法更新已保存的曲库。原索引已保留，请检查浏览器存储空间后重新扫描。'
            return
          }
          temporary.value.add(id)
          warning.value = '本次索引未能保存，刷新后需要重新选择文件夹。'
        }
      }
      roots.value = previous ? roots.value.map(row => row.id === id ? root : row) : [...roots.value, root]
      locked.value.delete(id)
      await reconcile()
      return { count: entries.length, reused: result.reused, skipped: result.skipped }
    } catch (error) {
      if (signal.aborted) return
      if (error instanceof Error && ['NotFoundError', 'NotAllowedError', 'SecurityError'].includes(error.name)) {
        if (id && byId.value.has(id)) locked.value.add(id)
        problem.value = '文件夹已移动或权限失效，请重新连接。原索引仍保留。'
      } else {
        problem.value = error instanceof Error ? error.message : '扫描失败，请重试'
      }
    } finally {
      progress.value = undefined
      controller = undefined
    }
  }

  function refresh(root: LibraryRoot, prompt = true) { return scan(root.source, root.name, root.id, prompt) }
  function addFiles(files: File[]) {
    const { name, source } = temporaryFiles(files)
    return scan(source, name)
  }

  async function access<T>(key: string, read: (source: LocalSource, track: LocalTrack) => Promise<T>) {
    const track = byKey.value.get(key)
    const root = track && byId.value.get(track.rootId)
    if (!track || !root) throw new Error('歌曲已从本地音乐库移除')
    if (locked.value.has(root.id)) throw new DOMException('请在本地音乐中重新授权文件夹', 'NotAllowedError')
    try {
      return await read(root.source, track)
    } catch (error) {
      if (byId.value.has(root.id) && error instanceof Error && ['NotAllowedError', 'SecurityError'].includes(error.name)) {
        locked.value.add(root.id)
        throw new DOMException('请在本地音乐中重新授权文件夹', 'NotAllowedError')
      }
      throw error
    }
  }
  const file = (key: string) => access(key, async (source, track) => (await import('@/local/scan')).readLocalFile(source, track.path))
  const artwork = (key: string) => access(key, async (source, track) => track.hasCover
    ? (await import('@/local/scan')).readLocalArtwork(source, track) : undefined)
  const lyrics = (key: string) => access(key, async (source, track) => (await import('@/local/scan')).readLocalLyrics(source, track))

  return {
    roots, tracks, byKey, byId, locked, temporary, ready, query, problem, warning, scanning, progress,
    asSong, restore, remove, cancel, scan, refresh, addFiles, file, artwork, lyrics,
    favorites, isFavorite, toggleFavorite, history, played, clearHistory, lists, saveList, deleteList,
    presets, savePreset, forgetPreset,
  }
})
