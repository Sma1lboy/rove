import "./storage-exception.ts"
import { IDBCursor, IDBDatabase, IDBFactory, IDBIndex, IDBKeyRange, IDBObjectStore, indexedDB } from "fake-indexeddb"
import { host } from "../globals/host.ts"
import { held, lift, readOnDemand } from "./storage-blobs.ts"
import { clone, pack, unpack } from "./storage-clone.ts"

const G = globalThis as any
const SCHEMA = "$schema"

const pending = new WeakMap<object, string[]>()
const restoring = new WeakSet<object>()
const blobs = new WeakMap<object, string[]>()
let persists = false

const save = (db: string, store: string, key: string, record: string) =>
  `${JSON.stringify([db, store])}\n${key}\n${record}`

function watch(tx: any) {
  let lines = pending.get(tx)
  if (lines) return lines
  const all: string[] = (lines = [])
  const taken: string[] = []
  pending.set(tx, all)
  blobs.set(tx, taken)
  const forget = () => taken.forEach((id) => held.delete(id))
  tx.addEventListener("complete", () => {
    for (const id of taken) host("idb-blob", `${id} ${held.get(id)}`)
    for (const one of all) host("idb", one)
    forget()
  })
  tx.addEventListener("abort", forget)
  return all
}

const later = (tx: any, line: string) => void (restoring.has(tx) || watch(tx).push(line))

function record() {
  const Store = IDBObjectStore.prototype as any
  for (const name of ["put", "add"]) {
    const real = Store[name]
    Store[name] = function (value: any, ...key: any[]) {
      let stored = value
      let text = ""
      if (!restoring.has(this.transaction)) {
        if (persists) {
          watch(this.transaction)
          stored = lift(value, blobs.get(this.transaction)!)
        }
        text = pack(stored)
      }
      const request = real.call(this, stored, ...key)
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
  for (const source of [Store, IDBIndex.prototype as any])
    for (const [name, many] of [
      ["get", false],
      ["getAll", true],
    ] as const) {
      const real = source[name]
      source[name] = function (...args: any[]) {
        return readOnDemand(real.apply(this, args), many)
      }
    }
  const Database = IDBDatabase.prototype as any
  const dropStore = Database.deleteObjectStore
  Database.deleteObjectStore = function (name: string) {
    host("idb", save(this.name, name, "", ""))
    return dropStore.call(this, name)
  }
}

function saveSchema(db: any) {
  const names = [...db.objectStoreNames]
  const tx = names.length ? db.transaction(names) : undefined
  const stores = names.map((name: any) => {
    const store = tx!.objectStore(name)
    const indexes = [...store.indexNames].map((index: any) => {
      const x = store.index(index)
      return [index, x.keyPath, x.unique, x.multiEntry]
    })
    return [name, { keyPath: store.keyPath, autoIncrement: store.autoIncrement, indexes }]
  })
  host("idb", save(db.name, SCHEMA, '"schema"', pack({ version: db.version, stores })))
}

type Schema = { version: number; stores: [string, { keyPath: any; autoIncrement: boolean; indexes: any[][] }][] }
type Saved = { schema?: Schema; rows: [store: string, key: any, value: any][] }

function restore(name: string, { schema, rows }: Saved, done: () => void) {
  if (!schema) return done()
  const stores = new Map(schema.stores)
  const open = indexedDB.open(name, schema.version)
  open.onupgradeneeded = () => {
    for (const [store, { keyPath, autoIncrement, indexes }] of stores) {
      const made = open.result.createObjectStore(store, { keyPath, autoIncrement })
      for (const [index, path, unique, multiEntry] of indexes)
        made.createIndex(index as string, path, { unique: !!unique, multiEntry: !!multiEntry })
    }
  }
  open.onerror = done
  open.onsuccess = () => {
    const db = open.result
    const names = [...new Set(rows.map((row) => row[0]))].filter((store) => stores.has(store))
    if (names.length) {
      const tx = db.transaction(names, "readwrite")
      restoring.add(tx)
      for (const [store, key, value] of rows) {
        const schema = stores.get(store)
        if (schema) tx.objectStore(store).put(value, schema.keyPath === null ? key : undefined)
      }
    }
    db.close()
    done()
  }
}

let loaded: (() => void) | undefined
const ready = new Promise<void>((done) => (loaded = done))
const saved = new Map<string, Saved>()

G.__idb = (text: string | boolean) => {
  if (typeof text === "boolean") {
    persists = text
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
  if (!db) saved.set(name, (db = { rows: [] }))
  if (store === SCHEMA) db.schema = value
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
    let upgraded = false
    for (const type of ["upgradeneeded", "success", "error", "blocked"])
      real[`on${type}`] = (event: any) => {
        if (type === "upgradeneeded") upgraded = true
        if (type === "success" && method === "open" && upgraded) saveSchema(real.result)
        if (type === "success" && method === "deleteDatabase") host("idb", save(args[0], "", "", ""))
        request[`on${type}`]?.(event)
      }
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
