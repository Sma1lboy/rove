// postMessage between two JavaScriptCore machines. JSON with tags for what rove-web
// sends and JSON loses: typed arrays, array buffers, maps, sets, dates, odd numbers.
const G = globalThis as any
const TYPES = /^(Int8|Uint8|Uint8Clamped|Int16|Uint16|Int32|Uint32|Float32|Float64|BigInt64|BigUint64)Array$/

const base64 = (b: ArrayBufferLike, at = 0, n = b.byteLength - at) => (new Uint8Array(b, at, n) as any).toBase64()

export function encode(value: unknown): string {
  return JSON.stringify(value, function (this: any, key, v) {
    const raw = this[key]
    if (ArrayBuffer.isView(raw)) {
      const name = raw.constructor.name
      return { $t: TYPES.test(name) ? name : "Uint8Array", d: base64(raw.buffer, raw.byteOffset, raw.byteLength) }
    }
    if (raw instanceof ArrayBuffer) return { $t: "ArrayBuffer", d: base64(raw) }
    if (raw instanceof Map) return { $t: "Map", d: [...raw] }
    if (raw instanceof Set) return { $t: "Set", d: [...raw] }
    if (raw instanceof Date) return { $t: "Date", d: raw.getTime() }
    if (typeof raw === "number" && !Number.isFinite(raw)) return { $t: "Number", d: String(raw) }
    if (raw === undefined && Array.isArray(this)) return { $t: "undefined" }
    return v
  })
}

export function decode(json: string): any {
  return JSON.parse(json, (_key, v) => {
    if (!v || typeof v !== "object" || typeof v.$t !== "string") return v
    if (v.$t === "undefined") return undefined
    if (v.$t === "Number") return Number(v.d)
    if (v.$t === "Date") return new Date(v.d)
    if (v.$t === "Map") return new Map(v.d)
    if (v.$t === "Set") return new Set(v.d)
    const bytes = (Uint8Array as any).fromBase64(v.d) as Uint8Array
    if (v.$t === "ArrayBuffer") return bytes.buffer
    return TYPES.test(v.$t) ? new G[v.$t](bytes.buffer) : v
  })
}
