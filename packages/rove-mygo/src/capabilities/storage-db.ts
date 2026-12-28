import "./storage-exception.ts"
import { IDBCursor, IDBDatabase, IDBFactory, IDBKeyRange, IDBObjectStore, indexedDB } from "fake-indexeddb"
import { host } from "../globals/host.ts"

const G = globalThis as any
const SCHEMA = "$schema"

function clone(x: any): any {
  if (typeof x !== "object" || x === null) return x
  if (ArrayBuffer.isView(x)) return new (x.constructor as any)((x as any).slice().buffer)
  if (x instanceof ArrayBuffer) return x.slice(0)
  if (x instanceof Date) return new Date(x.getTime())
  if (Array.isArray(x)) return x.map(clone)
  const out: any = {}
  for (const k in x) out[k] = clone(x[k])
  return out
}

const pack = (value: any) =>
  JSON.stringify(value, (_, x) => (x instanceof Uint8Array ? { $b: (x as any).toBase64() } : x))
const unpack = (text: string) =>
  JSON.parse(text, (_, x) => (typeof x?.$b === "string" ? (Uint8Array as any).fromBase64(x.$b) : x))

const pending = new WeakMap<object, string[]>()
const restoring = new WeakSet<object>()

const save = (db: string, store: string, key: string, record: string) =>
  `${JSON.stringify([db, store])}\n${key}\n${record}`

function later(tx: any, line: string) {
  if (restoring.has(tx)) return
  let lines = pending.get(tx)
  if (!lines) {
    const all: string[] = (lines = [])
    pending.set(tx, all)
    tx.addEventListener("complete", () => {
      for (const one of all) host("idb", one)
    })
  }
  lines.push(line)
}

function record() {
  const Store = IDBObjectStore.prototype as any
  for (const name of ["put", "add"]) {
    const real = Store[name]
    Store[name] = function (value: any, ...key: any[]) {
      const text = restoring.has(this.transaction) ? "" : pack(value)
      const request = real.call(this, value, ...key)
      request.addEventListener("success", () =>
        later(this.transaction, save(this.transaction.db.name, this.name, JSON.stringify(request.result), text)),
      )
      return request
    }
  }
  const remove = Store.delete
  Store.delete = function (query: any) {
    const db = this.transaction.db.name
    const forget = (key: any) => later(this.transaction, save(db, this.name, JSON.stringify(key), ""))
    if (query instanceof IDBKeyRange) {
      const keys = this.getAllKeys(query)
      keys.addEventListener("success", () => keys.result.forEach(forget))
      return remove.call(this, query)
    }
    const request = remove.call(this, query)
    request.addEventListener("success", () => forget(query))
    return request
  }
  const clear = Store.clear
  Store.clear = function () {
    const request = clear.call(this)
    request.addEventListener("success", () => later(this.transaction, save(this.transaction.db.name, this.name, "", "")))
    return request
  }
  const Cursor = IDBCursor.prototype as any
  const drop = Cursor.delete
  Cursor.delete = function () {
    const store = this.source.objectStore ?? this.source
    const key = JSON.stringify(this.primaryKey)
    const request = drop.call(this)
    request.addEventListener("success", () => later(store.transaction, save(store.transaction.db.name, store.name, key, "")))
    return request
  }
  const Database = IDBDatabase.prototype as any
  const create = Database.createObjectStore
  Database.createObjectStore = function (name: string, options?: any) {
    host("idb", save(this.name, SCHEMA, JSON.stringify(name), JSON.stringify(options?.keyPath ?? null)))
    return create.call(this, name, options)
  }
}

type Saved = { stores: Map<string, any>; rows: [store: string, key: any, value: any][] }

function restore(name: string, { stores, rows }: Saved, done: () => void) {
  const open = indexedDB.open(name, 1)
  open.onupgradeneeded = () => {
    for (const [store, keyPath] of stores) open.result.createObjectStore(store, keyPath === null ? {} : { keyPath })
  }
  open.onerror = done
  open.onsuccess = () => {
    const db = open.result
    const names = [...new Set(rows.map((row) => row[0]))].filter((store) => stores.has(store))
    if (names.length) {
      const tx = db.transaction(names, "readwrite")
      restoring.add(tx)
      for (const [store, key, value] of rows)
        if (stores.has(store)) tx.objectStore(store).put(value, stores.get(store) === null ? key : undefined)
    }
    db.close()
    done()
  }
}

let loaded: (() => void) | undefined
const ready = new Promise<void>((done) => (loaded = done))
const saved = new Map<string, Saved>()

G.__idb = (text: string | null) => {
  if (text === null) {
    let left = saved.size + 1
    const one = () => --left || loaded!()
    for (const [name, data] of saved) restore(name, data, one)
    saved.clear()
    return one()
  }
  const at = text.indexOf("\n")
  const next = text.indexOf("\n", at + 1)
  const [name, store] = JSON.parse(text.slice(0, at))
  const key = JSON.parse(text.slice(at + 1, next))
  const value = unpack(text.slice(next + 1))
  let db = saved.get(name)
  if (!db) saved.set(name, (db = { stores: new Map(), rows: [] }))
  if (store === SCHEMA) db.stores.set(key, value)
  else db.rows.push([store, key, value])
}

function gated(method: "open" | "deleteDatabase", args: any[]) {
  let real: any
  const request: any = {
    get result() {
      return real.result
    },
    get error() {
      return real.error
    },
    get transaction() {
      return real.transaction
    },
  }
  ready.then(() => {
    real = (indexedDB as any)[method](...args)
    for (const type of ["upgradeneeded", "success", "error", "blocked"])
      real[`on${type}`] = (event: any) => request[`on${type}`]?.(event)
  })
  return request
}

export function install() {
  G.structuredClone = clone
  record()
  G.IDBKeyRange = IDBKeyRange
  G.IDBFactory = IDBFactory
  G.indexedDB = {
    open: (...args: any[]) => gated("open", args),
    deleteDatabase: (...args: any[]) => gated("deleteDatabase", args),
    cmp: indexedDB.cmp.bind(indexedDB),
  }
  host("idb-load", "")
}
