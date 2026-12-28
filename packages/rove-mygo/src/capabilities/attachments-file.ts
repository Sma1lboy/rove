import { host } from "../globals/host.ts"
import { onHostEvent } from "../host/events.ts"

const G = globalThis as any
const CHUNK = 1 << 20

export interface Handed {
  id: number
  name: string
  size: number
  mtime: number
  type: string
}

const reads = new Map<number, { ok: (bytes: Uint8Array) => void; no: (error: Error) => void }>()
let asked = 0

export function fromBase64(text: string): Uint8Array {
  if ((Uint8Array as any).fromBase64) return (Uint8Array as any).fromBase64(text)
  const binary = G.atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

export function toBase64(bytes: Uint8Array): string {
  if ((bytes as any).toBase64) return (bytes as any).toBase64()
  let out = ""
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0)
    out += ABC[n >> 18]! + ABC[(n >> 12) & 63]!
    out += i + 1 < bytes.length ? ABC[(n >> 6) & 63]! : "="
    out += i + 2 < bytes.length ? ABC[n & 63]! : "="
  }
  return out
}

function btoa(text: unknown) {
  const s = String(text)
  const bytes = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c > 255) throw new Error("InvalidCharacterError")
    bytes[i] = c
  }
  return toBase64(bytes)
}

function atob(text: unknown): string {
  if ((Uint8Array as any).fromBase64) {
    const bytes = (Uint8Array as any).fromBase64(String(text)) as Uint8Array
    let out = ""
    for (let i = 0; i < bytes.length; i += 8192)
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192) as any)
    return out
  }
  let clean = String(text).replace(/\s+/g, "")
  if (clean.length % 4 === 0) clean = clean.replace(/==?$/, "")
  if (clean.length % 4 === 1 || /[^A-Za-z0-9+/]/.test(clean)) throw new Error("InvalidCharacterError")
  let out = ""
  let held = 0
  let bits = 0
  for (const c of clean) {
    held = ((held << 6) | ABC.indexOf(c)) & 0xffffff
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out += String.fromCharCode((held >> bits) & 255)
    }
  }
  return out
}

function readChunk(id: number, from: number, to: number) {
  return new Promise<Uint8Array>((ok, no) => {
    reads.set(++asked, { ok, no })
    host("file-read", `${asked} ${id} ${from} ${to}`)
  })
}

const clamp = (at: number, size: number) => (at < 0 ? Math.max(size + at, 0) : Math.min(at, size))

// A blob is bytes in memory, or a range of a file the person handed over,
// read from disk only when its bytes are asked for.
export class Bytes {
  type: string
  memory?: Uint8Array
  id = 0
  from = 0
  size = 0
  constructor(parts: any[] = [], options: any = {}) {
    this.type = String(options.type ?? "").toLowerCase()
    const encoded = [...parts].map((part) => {
      if (part instanceof Bytes) {
        if (!part.memory) throw new Error("a blob cannot be built from a file on disk")
        return part.memory
      }
      if (part instanceof ArrayBuffer) return new Uint8Array(part)
      if (ArrayBuffer.isView(part)) return new Uint8Array(part.buffer, part.byteOffset, part.byteLength)
      return new G.TextEncoder().encode(String(part)) as Uint8Array
    })
    const all = new Uint8Array(encoded.reduce((n, p) => n + p.length, 0))
    let at = 0
    for (const p of encoded) {
      all.set(p, at)
      at += p.length
    }
    this.memory = all
    this.size = all.length
  }
  slice(start = 0, end = this.size, type = "") {
    const a = clamp(start, this.size)
    const z = Math.max(clamp(end, this.size), a)
    const cut = new Bytes([], { type })
    cut.size = z - a
    if (this.memory) cut.memory = this.memory.subarray(a, z)
    else {
      cut.memory = undefined
      cut.id = this.id
      cut.from = this.from + a
    }
    return cut
  }
  async bytes() {
    if (this.memory) return this.memory.slice()
    const all = new Uint8Array(this.size)
    for (let at = 0; at < this.size; at += CHUNK)
      all.set(await readChunk(this.id, this.from + at, this.from + Math.min(at + CHUNK, this.size)), at)
    return all
  }
  async arrayBuffer() {
    return (await this.bytes()).buffer
  }
  async text() {
    return new G.TextDecoder().decode(await this.bytes()) as string
  }
  get [Symbol.toStringTag]() {
    return "Blob"
  }
}

export class NamedFile extends Bytes {
  name: string
  lastModified: number
  webkitRelativePath = ""
  constructor(parts: any[], name: string, options: any = {}) {
    super(parts, options)
    this.name = String(name)
    this.lastModified = options.lastModified ?? Date.now()
  }
  get [Symbol.toStringTag]() {
    return "File"
  }
}

export function handedFile(info: Handed) {
  const file = new NamedFile([], info.name, { type: info.type, lastModified: info.mtime })
  file.memory = undefined
  file.id = info.id
  file.size = info.size
  return file
}

export class FileList extends Array<NamedFile> {
  item(i: number) {
    return this[i] ?? null
  }
  static holding(files: NamedFile[]) {
    const list = new FileList()
    for (const file of files) list.push(file)
    return list
  }
}

export function install() {
  G.atob = atob
  G.btoa = btoa
  G.Blob = Bytes
  G.File = NamedFile
  G.FileList = FileList
  onHostEvent("file-read", (x) => {
    reads.get(x.req)?.no(Object.assign(new Error(x.error), { name: "NotReadableError" }))
    reads.delete(x.req)
  })
  G.__fileRead = ([req, data]: [number, string]) => {
    reads.get(req)?.ok(fromBase64(data))
    reads.delete(req)
  }
}
