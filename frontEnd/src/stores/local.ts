import { computed, ref, shallowRef } from 'vue'
import { defineStore } from 'pinia'
import { usePlayerStore, type PlaylistItem } from './player'
import { canRead, canWrite, matchFolder, temporaryFiles } from '@/local/sources'
import { requireWriteAccess } from '@/local/tool-scope'
import { readPortable, writePortable, clearPortable } from '@/local/portable'
import { forgetViews } from '@/local/view-memory'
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
  const names = computed(() => {
    const labels = new Map<string, string>()
    const used = new Set<string>()
    for (const root of roots.value) {
      const base = root.name || '本地音乐'
      let name = base
      let count = 1
      while (used.has(name)) name = base + ' (' + ++count + ')'
      used.add(name)
      labels.set(root.id, name)
    }
    return labels
  })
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
  const updating = ref(false)
  const scanning = computed(() => !!progress.value || updating.value)
  let pictures: ReturnType<typeof import('@/local/thumbnails').createThumbnails> | undefined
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
      localAlbumArtist: track.albumArtist || track.artist || '未知歌手',
      artists: [{ id: 0, name: track.artist || '未知歌手' }],
      album: { id: 0, name: track.album },
    }
  }

  const pendingFavorites = 'lyricfinder.pendingFavorites'
  function recoverFavorites() {
    try {
      const saved = sessionStorage.getItem(pendingFavorites)
      if (!saved) return
      sessionStorage.removeItem(pendingFavorites)
      const draft = JSON.parse(saved)
      // A completed write or an edit in another tab takes precedence.
      if (draft?.revision !== revision || !Array.isArray(draft.favorites)) return
      if (!draft.favorites.every((key: unknown) => typeof key === 'string')) return
      favorites.value = new Set<string>(draft.favorites.filter((key: string) => byKey.value.has(key)))
    } catch { return }
    void persist(true)
  }

  function restore() {
    return restoring ??= (async () => {
      try {
        const [saved, prefs] = await Promise.all([readFolders(), readPreferences()])
        const entries = saved.filter(root => !(root.source instanceof Map) && root.source?.kind === 'directory')
        await Promise.all(entries.map(async root => {
          if (!await canRead(root.source).catch(() => false)) locked.value.add(root.id)
        }))
        roots.value = entries.sort((a, b) => (a.addedAt ?? a.scannedAt) - (b.addedAt ?? b.scannedAt))
        if (prefs) {
          revision = prefs.revision ?? 0
          presets.value = prefs.presets ?? []
          favorites.value = new Set(prefs.favorites.filter(key => byKey.value.has(key)))
          history.value = Object.fromEntries(Object.entries(prefs.history).filter(([key]) => byKey.value.has(key)))
          lists.value = prefs.lists.filter(list => !list.rootId || byId.value.has(list.rootId))
            .map(list => ({ ...list, keys: list.keys.filter(key => byKey.value.has(key)) }))
        }
        recoverFavorites()
      } catch {
        warning.value = '无法打开本地索引，新增内容可能仅在本次打开时有效。'
      } finally {
        ready.value = true
      }
      // Display the saved index before starting opt-in background checks.
      for (const root of roots.value) {
        if (!root.autoRefresh || locked.value.has(root.id) || scanning.value) continue
        const result = await refresh(root, false)
        if (!result) break
      }
    })()
  }

  let pending = Promise.resolve()
  function persist(keepFavoritesOnReload = false) {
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
    if (keepFavoritesOnReload) {
      // On a quick reload the document can disappear before IndexedDB even opens.
      const remember = () => {
        try {
          sessionStorage.setItem(pendingFavorites, JSON.stringify({ revision, favorites: data.favorites }))
        } catch { /* Session storage may be unavailable. */ }
      }
      window.addEventListener('pagehide', remember, { once: true })
      void pending.then(() => window.removeEventListener('pagehide', remember))
    }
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
    void persist(true)
  }

  function played(key: string) {
    if (!byKey.value.has(key)) return
    const previous = history.value[key]
    history.value = { ...history.value, [key]: { count: (previous?.count ?? 0) + 1, last: Date.now() } }
    void persist()
  }

  function clearHistory(rootId?: string) {
    history.value = rootId ? Object.fromEntries(Object.entries(history.value)
      .filter(([key]) => byKey.value.get(key)?.rootId !== rootId)) : {}
    void persist()
  }

  function saveList(name: string, keys: string[], id = identifier(), rootId?: string) {
    const owner = lists.value.find(list => list.id === id)?.rootId ?? rootId
    const updated = { id, name: name.trim(), keys: [...new Set(keys.filter(key => byKey.value.has(key)))],
      rootId: owner && !temporary.value.has(owner) && keys.every(key => byKey.value.get(key)?.rootId === owner) ? owner : undefined }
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

  async function importLists(root: LibraryRoot) {
    const { readLists } = await import('@/local/portable-lists')
    const incoming = await readLists(root)
    const existing = new Set(lists.value.map(list => list.name))
    const added: LocalList[] = []
    for (const list of incoming) {
      if (existing.has(list.name)) continue
      existing.add(list.name)
      added.push({ ...list, rootId: root.id, id: identifier() })
    }
    if (added.length) {
      lists.value = [...added, ...lists.value]
      await persist()
    }
    return added.length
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
      && lists.value.every(list => (!list.rootId || byId.value.has(list.rootId)) && list.keys.every(has))
      && presets.value.every(item => !item.criteria.root || byId.value.has(item.criteria.root))) return
    favorites.value = new Set([...favorites.value].filter(has))
    history.value = Object.fromEntries(Object.entries(history.value).filter(([key]) => has(key)))
    lists.value = lists.value.filter(list => !list.rootId || byId.value.has(list.rootId))
      .map(list => ({ ...list, keys: list.keys.filter(has) }))
    presets.value = presets.value.filter(item => !item.criteria.root || byId.value.has(item.criteria.root))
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
    pictures?.forget(id)
    forgetViews(id)
    locked.value.delete(id)
    temporary.value.delete(id)
    await reconcile()
  }

  function cancel() { controller?.abort() }

  function replaceRoot(root: LibraryRoot) {
    roots.value = byId.value.has(root.id) ? roots.value.map(old => old.id === root.id ? root : old) : [...roots.value, root]
  }

  async function publish(root: LibraryRoot, partial = false) {
    const { id, source } = root
    root.addedAt ??= byId.value.get(id)?.scannedAt ?? Date.now()
    if (source instanceof Map) temporary.value.add(id)
    else {
      if (root.portable) {
        try {
          if (!await canWrite(source)) throw new Error('请重新开启随库缓存以授权写入')
          await writePortable(root, !partial, false)
          root.portableAt = root.scannedAt
        } catch (error) {
          root.portable = false
          warning.value = '随库缓存未同步，已暂停写入。' + (error instanceof Error ? error.message : '')
        }
      }
      try {
        await saveFolder(root)
        temporary.value.delete(id)
      } catch {
        if (!partial && byId.value.has(id) && !temporary.value.has(id)) {
          problem.value = '无法更新已保存的曲库。原索引已保留，请检查浏览器存储空间后重新扫描。'
          return false
        }
        if (!byId.value.has(id)) temporary.value.add(id)
        warning.value = '浏览器未能保存本次索引，请检查存储空间并重新扫描。'
      }
    }
    replaceRoot(root)
    locked.value.delete(id)
    await reconcile()
    return true
  }

  async function afterWrite(id: string, paths: Set<string>, lyrics: boolean) {
    const root = byId.value.get(id)
    if (!root || scanning.value) return
    updating.value = true
    try {
      const { refreshWritten } = await import('@/local/scan')
      const result = await refreshWritten(root.source, root.tracks, paths, lyrics)
      if (result.failed) warning.value = '部分文件写入后无法读取，请重新扫描。'
      await publish({ ...root, tracks: result.tracks, scannedAt: Date.now() }, true)
    } catch {
      warning.value = '更新索引失败，请重新扫描该曲库。'
    } finally {
      updating.value = false
    }
  }

  async function configure(id: string, action: 'enable' | 'disable' | 'clear' | 'auto') {
    const root = byId.value.get(id)
    if (scanning.value || !root || root.source instanceof Map) return false
    updating.value = true
    problem.value = ''
    try {
      if (action === 'enable' || action === 'clear') await requireWriteAccess(root.source)
      await pictures?.pause(id)
      const updated = { ...root }
      if (action === 'auto') updated.autoRefresh = !root.autoRefresh
      else {
        updated.portable = action === 'enable'
        if (action === 'enable') {
          await writePortable(root)
          updated.portableAt = root.scannedAt
        }
        if (action === 'clear') {
          await clearPortable(root.source)
          pictures?.forget(id)
          updated.portableAt = undefined
        }
      }
      try {
        await saveFolder(updated)
      } catch {
        warning.value = '当前曲库设置只在本次打开时有效，请检查浏览器存储空间。'
      }
      if (warning.value.startsWith('随库缓存') || warning.value.startsWith('无法读取 .lf_cache')) warning.value = ''
      replaceRoot(updated)
      return true
    } catch (e) {
      problem.value = e instanceof Error ? e.message : '无法更新曲库设置，请检查权限'
      return false
    } finally {
      pictures?.resume(id)
      updating.value = false
    }
  }

  async function scan(source: LocalSource, name: string, existing?: string, prompt = true, force = false) {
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
      if (!existing && previous) {
        locked.value.delete(id)
        return { id, count: previous.tracks.length, reused: previous.tracks.length, skipped: previous.skipped, cached: true, existing: true }
      }
      if (!previous && !(source instanceof Map)) {
        const cached = await readPortable(source, id).catch(() => {
          warning.value = '无法读取 .lf_cache，已改为扫描文件夹。可在曲库设置中重建缓存。'
        })
        signal.throwIfAborted()
        if (cached?.tracks.length) {
          controller = undefined
          const root = { id, source, name, ...cached, portableAt: cached.scannedAt }
          if (!await publish(root)) return
          return { id, count: cached.tracks.length, reused: cached.tracks.length, skipped: cached.skipped, cached: true, existing: false }
        }
      }
      const { scanLibrary } = await import('@/local/scan')
      signal.throwIfAborted()
      const result = await scanLibrary(id, source, previous?.tracks || [], signal, (done, total) => {
        if (!signal.aborted) progress.value = { name, done, total }
      }, force)
      signal.throwIfAborted()
      if (!result.tracks.length && (!previous || result.skipped)) {
        throw new Error(result.skipped ? '无法读取所选音频，请检查文件格式' : '未找到支持的音频，请选择其他文件或文件夹')
      }
      const scannedAt = Date.now()
      const entries = result.tracks.map(track => ({
        ...track, added: byKey.value.get(track.key)?.added ?? scannedAt,
      }))
      const root = { ...previous, id, source, name, tracks: entries, scannedAt, skipped: result.skipped }
      // Publishing the new snapshot is atomic from the player's perspective.
      controller = undefined
      if (!await publish(root)) return
      return { id, count: entries.length, reused: result.reused, skipped: result.skipped, cached: false, existing: false }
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

  function refresh(root: LibraryRoot, prompt = true, force = false) { return scan(root.source, root.name, root.id, prompt, force) }
  async function reconnect(root: LibraryRoot) {
    problem.value = ''
    if (!await canRead(root.source, true).catch(() => false)) {
      problem.value = '未获得读取权限，请重新授权'
      return
    }
    locked.value.delete(root.id)
    if (root.autoRefresh) await refresh(root, false)
  }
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
  const thumbnail = (key: string) => access(key, async (_, track) => {
    const { createThumbnails } = await import('@/local/thumbnails')
    pictures ??= createThumbnails(id => byId.value.get(id))
    const root = byId.value.get(track.rootId)
    if (root && track.hasCover) return pictures.get(root, track)
  })
  const lyrics = (key: string) => access(key, async (source, track) => (await import('@/local/scan')).readLocalLyrics(source, track))

  return {
    roots, tracks, byKey, byId, names, locked, temporary, ready, query, problem, warning, scanning, progress,
    reconnect, thumbnail, configure, afterWrite, importLists,
    asSong, restore, remove, cancel, scan, refresh, addFiles, file, artwork, lyrics,
    favorites, isFavorite, toggleFavorite, history, played, clearHistory, lists, saveList, deleteList,
    presets, savePreset, forgetPreset,
  }
})
