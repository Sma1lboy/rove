import "./storage-exception.ts"

const G = globalThis as any
const tag = (x: unknown) => Object.prototype.toString.call(x).slice(8, -1)
const refuse = (what: string) => new G.DOMException(`${what} could not be cloned.`, "DataCloneError")

export function clone(value: any, seen = new Map<any, any>()): any {
  if (typeof value === "function" || typeof value === "symbol") throw refuse(typeof value)
  if (typeof value !== "object" || value === null) return value
  if (seen.has(value)) return seen.get(value)
  const keep = <T>(copy: T) => (seen.set(value, copy), copy)
  if (ArrayBuffer.isView(value)) {
    const view = value as any
    return keep(new view.constructor(clone(view.buffer, seen), view.byteOffset, view.length ?? view.byteLength))
  }
  const kind = tag(value)
  if (kind === "ArrayBuffer") return keep(value.slice(0))
  if (kind === "Date") return keep(new Date(value.getTime()))
  if (kind === "RegExp") return keep(new RegExp(value.source, value.flags))
  if (kind === "Map") {
    const copy = keep(new Map())
    for (const [k, v] of value) copy.set(clone(k, seen), clone(v, seen))
    return copy
  }
  if (kind === "Set") {
    const copy = keep(new Set())
    for (const v of value) copy.add(clone(v, seen))
    return copy
  }
  if (kind !== "Array" && kind !== "Object") throw refuse(kind)
  if (G.Node && value instanceof G.Node) throw refuse("Node")
  const copy: any = keep(Array.isArray(value) ? new Array(value.length) : {})
  for (const k of Object.keys(value)) copy[k] = clone(value[k], seen)
  return copy
}

const bytesOf = (x: any) =>
  (ArrayBuffer.isView(x) ? new Uint8Array(x.buffer, x.byteOffset, x.byteLength) : new Uint8Array(x)) as any

export function pack(value: any): string {
  try {
    return JSON.stringify(value, function (this: any, key, packed) {
      const x = this[key]
      if (typeof x !== "object" || x === null) return packed
      const kind = tag(x)
      if (kind === "Uint8Array") return { $b: x.toBase64() }
      if (ArrayBuffer.isView(x) || kind === "ArrayBuffer") return { $v: kind, b: bytesOf(x).toBase64() }
      if (kind === "Date") return { $d: x.getTime() }
      if (kind === "Map") return { $m: [...x] }
      if (kind === "Set") return { $s: [...x] }
      return packed
    })
  } catch {
    throw refuse("A cyclic value")
  }
}

export const unpack = (text: string) =>
  JSON.parse(text, (_, x) => {
    if (typeof x !== "object" || x === null) return x
    if (typeof x.$b === "string") return (Uint8Array as any).fromBase64(x.$b)
    if (typeof x.$v === "string") {
      const buffer = (Uint8Array as any).fromBase64(x.b).buffer
      return x.$v === "ArrayBuffer" ? buffer : new G[x.$v](buffer)
    }
    if (typeof x.$d === "number") return new Date(x.$d)
    if (Array.isArray(x.$m)) return new Map(x.$m)
    if (Array.isArray(x.$s)) return new Set(x.$s)
    return x
  })
