import { host } from "../globals/host.ts"

const G = globalThis as any
const LARGE = 64 * 1024

export const held = new Map<string, string>()

const reads = new Map<number, (bytes: string | null) => void>()
let seq = 0

G.__idbRead = ([id, bytes]: [number, string | null]) => {
  reads.get(id)?.(bytes)
  reads.delete(id)
}

const large = (x: any) => x instanceof Uint8Array && x.byteLength >= LARGE

export function lift(value: any, taken: string[]): any {
  const ref = (bytes: any) => {
    const id = G.crypto.randomUUID()
    held.set(id, bytes.toBase64())
    taken.push(id)
    return { $blob: id }
  }
  if (large(value)) return ref(value)
  if (Object.prototype.toString.call(value) !== "[object Object]" || !Object.values(value).some(large)) return value
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, large(v) ? ref(v) : v]))
}

const isRef = (x: any) => typeof x?.$blob === "string"

const read = (id: string) =>
  new Promise<string | null>((done) => {
    const kept = held.get(id)
    if (kept !== undefined) return done(kept)
    reads.set(++seq, done)
    host("idb-read", `${seq} ${id}`)
  })

async function fill(value: any): Promise<any> {
  if (isRef(value)) {
    const bytes = await read(value.$blob)
    return bytes === null ? undefined : (Uint8Array as any).fromBase64(bytes)
  }
  if (typeof value !== "object" || value === null || !Object.values(value).some(isRef)) return value
  const entries = await Promise.all(Object.entries(value).map(async ([k, v]) => [k, isRef(v) ? await fill(v) : v]))
  return Object.fromEntries(entries)
}

const holdsRef = (x: any) =>
  isRef(x) || (typeof x === "object" && x !== null && !ArrayBuffer.isView(x) && Object.values(x).some(isRef))

export function readOnDemand(request: any, many: boolean) {
  let handler: any
  const run = (event: any) => {
    const result = request.result
    if (!(many ? result.some(holdsRef) : holdsRef(result))) return handler?.call(request, event)
    ;(many ? Promise.all(result.map(fill)) : fill(result)).then((filled) => {
      request.result = filled
      handler?.call(request, event)
    })
  }
  Object.defineProperty(request, "onsuccess", { configurable: true, get: () => run, set: (fn) => (handler = fn) })
  return request
}
