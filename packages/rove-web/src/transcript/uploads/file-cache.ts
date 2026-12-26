export const ATTACH = "rove.web.attach."
const DB_NAME = "rove-attachments"
const STORE = "pending-files"
const CHUNK_BYTES = 1024 * 1024
const MAX_CACHED_BYTES = 32 * 1024 * 1024
const KEEP_MS = 24 * 60 * 60 * 1000

interface Meta {
  readonly id: string
  readonly kind: "meta"
  readonly at: number
  readonly name: string
  readonly type: string
  readonly size: number
  readonly chunks: number
}

interface Chunk {
  readonly id: string
  readonly kind: "chunk"
  readonly at: number
  readonly bytes: Uint8Array<ArrayBuffer>
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null)
  return new Promise((resolve) => {
    let request: IDBOpenDBRequest
    try {
      request = indexedDB.open(DB_NAME, 1)
    } catch {
      resolve(null)
      return
    }
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => resolve(null)
    request.onblocked = () => resolve(null)
  })
}

function answer<T>(request: IDBRequest<T>): Promise<T | undefined> {
  return new Promise((resolve) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => resolve(undefined)
  })
}

function settled(tx: IDBTransaction): Promise<boolean> {
  return new Promise((resolve) => {
    tx.oncomplete = () => resolve(true)
    tx.onerror = () => resolve(false)
    tx.onabort = () => resolve(false)
  })
}

async function readRow(db: IDBDatabase, id: string): Promise<Meta | Chunk | undefined> {
  return (await answer(db.transaction(STORE, "readonly").objectStore(STORE).get(id))) as Meta | Chunk | undefined
}

async function putRow(db: IDBDatabase, row: Meta | Chunk): Promise<boolean> {
  const tx = db.transaction(STORE, "readwrite")
  const done = settled(tx)
  tx.objectStore(STORE).put(row)
  return done
}

async function dropRows(db: IDBDatabase, id: string): Promise<void> {
  const tx = db.transaction(STORE, "readwrite")
  const done = settled(tx)
  const store = tx.objectStore(STORE)
  store.delete(id)
  const cursor = store.openCursor(IDBKeyRange.bound(`${id}#`, `${id}#\uffff`))
  cursor.onsuccess = () => {
    const found = cursor.result
    if (!found) return
    found.delete()
    found.continue()
  }
  await done
}

async function sweep(db: IDBDatabase): Promise<void> {
  const tx = db.transaction(STORE, "readwrite")
  const done = settled(tx)
  const request = tx.objectStore(STORE).openCursor()
  request.onsuccess = () => {
    const cursor = request.result
    if (!cursor) return
    const row = cursor.value as { readonly at?: unknown }
    if (typeof row.at === "number" && Date.now() - row.at > KEEP_MS) cursor.delete()
    cursor.continue()
  }
  await done
}

export async function keepFile(id: string, file: File): Promise<boolean> {
  if (file.size > MAX_CACHED_BYTES) return false
  const db = await openDb()
  if (!db) return false
  try {
    const chunks = Math.max(1, Math.ceil(file.size / CHUNK_BYTES))
    const at = Date.now()
    for (let i = 0; i < chunks; i++) {
      const bytes = new Uint8Array(
        await file.slice(i * CHUNK_BYTES, Math.min((i + 1) * CHUNK_BYTES, file.size)).arrayBuffer(),
      )
      const row: Chunk = { id: `${id}#${i}`, kind: "chunk", at, bytes }
      if (!(await putRow(db, row))) return false
    }
    const meta: Meta = { id, kind: "meta", at, name: file.name, type: file.type, size: file.size, chunks }
    if (!(await putRow(db, meta))) return false
    await sweep(db)
    return true
  } catch {
    return false
  } finally {
    db.close()
  }
}

export async function takeFile(id: string): Promise<File | null> {
  const db = await openDb()
  if (!db) return null
  try {
    const meta = await readRow(db, id)
    if (!meta || !("chunks" in meta) || Date.now() - meta.at > KEEP_MS) return null
    const parts: Uint8Array<ArrayBuffer>[] = []
    for (let i = 0; i < meta.chunks; i++) {
      const row = await readRow(db, `${id}#${i}`)
      if (!row || !("bytes" in row) || !(row.bytes instanceof Uint8Array)) return null
      parts.push(row.bytes)
    }
    return new File(parts, meta.name || "file", { type: meta.type })
  } catch {
    return null
  } finally {
    db.close()
  }
}

export async function dropFile(id: string): Promise<void> {
  const db = await openDb()
  if (!db) return
  try {
    await dropRows(db, id)
  } catch {
  } finally {
    db.close()
  }
}

export async function clearCachedAttachments(): Promise<void> {
  try {
    const storage = typeof sessionStorage === "undefined" ? null : sessionStorage
    if (storage) {
      const keys: string[] = []
      if (typeof storage.length === "number" && typeof storage.key === "function") {
        for (let i = 0; i < storage.length; i++) {
          const key = storage.key(i)
          if (key?.startsWith(ATTACH)) keys.push(key)
        }
      } else {
        for (const key of Object.keys(storage)) if (key.startsWith(ATTACH)) keys.push(key)
      }
      for (const key of keys) storage.removeItem(key)
    }
  } catch {}
  const db = await openDb()
  if (!db) return
  try {
    const tx = db.transaction(STORE, "readwrite")
    const done = settled(tx)
    tx.objectStore(STORE).clear()
    await done
  } catch {
  } finally {
    db.close()
  }
}
