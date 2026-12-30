import type { LibraryRoot, Preferences } from './types'

// Only directory handles and their index are durable. Never structured-clone
// an imported File/Blob or a temporary selection into browser storage.
function connect(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('lyricfinder-local', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('folders', { keyPath: 'id' })
      request.result.createObjectStore('preferences')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Database upgrade blocked'))
  })
}

async function transaction<T>(store: string, mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await connect()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(store, mode)
      const request = run(tx.objectStore(store))
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

export function readFolders(): Promise<LibraryRoot[]> {
  return transaction('folders', 'readonly', store => store.getAll())
}

export function readPreferences(): Promise<Preferences | undefined> {
  return transaction('preferences', 'readonly', store => store.get('library'))
}

export async function saveFolder(root: LibraryRoot) {
  if (root.source instanceof Map) return
  await transaction('folders', 'readwrite', store => store.put(root))
}

export async function deleteFolder(id: string) {
  await transaction('folders', 'readwrite', store => store.delete(id))
}

export class StalePreferencesError extends Error {}

export async function savePreferences(data: Preferences, expected: number) {
  // IndexedDB serializes readwrite transactions across tabs. Check and update
  // the revision in one transaction so an old tab can't silently undo edits.
  let stale = false
  await transaction('preferences', 'readwrite', store => {
    const request = store.get('library')
    request.onsuccess = () => {
      if ((request.result?.revision ?? 0) !== expected) {
        stale = true
        return
      }
      store.put({ ...data, revision: expected + 1 }, 'library')
    }
    return request
  })
  if (stale) throw new StalePreferencesError('另一标签页已更新本地曲库，本页的收藏、歌单和播放记录等修改未保存。请刷新后重试。')
}
