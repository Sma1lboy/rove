import { host } from "./host.ts"
const G = globalThis as any

const chars = (b: any) => {
  if (b == null) return ""
  if (typeof b === "string") b = new TextEncoder().encode(b)
  const u = new Uint8Array(b.buffer ?? b, b.byteOffset ?? 0, b.byteLength)
  let s = ""
  for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192))
  return s
}

const waits = new Map<number, any>(),
  socks = new Map<number, any>()

let netSeq = 0

G.fetch = (u: any, o: any = {}) =>
  new Promise((ok, no) => {
    if (!G.__url) return no(new TypeError("no network layer"))
    const id = ++netSeq,
      abort = () => {
        waits.delete(id)
        no(o.signal.reason ?? Object.assign(new Error("aborted"), { name: "AbortError" }))
      }
    if (o.signal?.aborted) return abort()
    o.signal?.addEventListener("abort", abort)
    waits.set(id, { ok, no })
    const headers: any = {}
    new G.Headers(o.headers).forEach((v: string, k: string) => {
      headers[k] = v
    })
    Promise.resolve(o.body?.arrayBuffer ? o.body.arrayBuffer() : o.body).then((b) =>
      host(
        "fetch",
        JSON.stringify({
          ID: id,
          URL: new G.URL(u, G.location.href).href,
          Method: o.method ?? "GET",
          Headers: headers,
          Body: chars(b),
        }),
      ),
    )
  })

G.WebSocket = class {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSING = 2
  static CLOSED = 3
  readyState = 0
  protocol = ""
  bufferedAmount = 0
  onopen: any = null
  onmessage: any = null
  onclose: any = null
  onerror: any = null
  l: [string, any][] = []
  id = ++netSeq
  constructor(
    public url: string,
    p: any = [],
  ) {
    if (!G.__url) return
    socks.set(this.id, this)
    host("ws", JSON.stringify([this.id, url, [].concat(p)]))
  }
  send(d: string) {
    host("wsend", `${this.id} ${d}`)
  }
  close() {
    if (this.readyState < 2) {
      this.readyState = 2
      host("wsclose", String(this.id))
    }
  }
  addEventListener(t: string, f: any) {
    this.l.push([t, f])
  }
  removeEventListener(t: string, f: any) {
    this.l = this.l.filter((x) => x[0] !== t || x[1] !== f)
  }
  fire(t: string, o: any = {}) {
    const e = { type: t, target: this, ...o }
    ;(this as any)[`on${t}`]?.(e)
    for (const [k, f] of this.l) if (k === t) f(e)
  }
}

G.__net = ([k, id, a, b, c]: any[]) => {
  if (k === "res" || k === "fail") {
    const w = waits.get(id)
    waits.delete(id)
    if (!w) return
    k === "fail"
      ? w.no(new TypeError(a))
      : w.ok(
          new G.Response(
            Uint8Array.from(c, (x: string) => x.charCodeAt(0)),
            { status: a, headers: b },
          ),
        )
    return
  }
  const s = socks.get(id)
  if (!s) return
  if (k === "open") {
    s.readyState = 1
    s.protocol = a
    s.fire("open")
  }
  if (k === "msg") s.fire("message", { data: a })
  if (k === "close") {
    socks.delete(id)
    s.readyState = 3
    if (a === 1006) s.fire("error")
    s.fire("close", { code: a, reason: "", wasClean: a !== 1006 })
  }
}

G.Headers = class {
  m = new Map<string, string>()
  constructor(o: any = {}) {
    for (const [k, v] of o[Symbol.iterator] ? o : Object.entries(o)) this.set(k, v as string)
  }
  get(k: string) {
    return this.m.get(k.toLowerCase()) ?? null
  }
  set(k: string, v: string) {
    this.m.set(k.toLowerCase(), v)
  }
  has(k: string) {
    return this.m.has(k.toLowerCase())
  }
  forEach(f: any) {
    this.m.forEach(f)
  }
}

G.Response = class {
  status: number
  headers: any
  ok: boolean
  constructor(
    public body: any = null,
    o: any = {},
  ) {
    this.status = o.status ?? 200
    this.ok = this.status < 300
    this.headers = new G.Headers(o.headers)
  }
  async text() {
    return typeof this.body === "string" ? this.body : new TextDecoder().decode(this.body)
  }
  async json() {
    return JSON.parse(await this.text())
  }
  async arrayBuffer() {
    return typeof this.body === "string" ? new TextEncoder().encode(this.body).buffer : this.body
  }
  async blob() {
    return new G.Blob([this.body])
  }
}

G.Response.json = (x: any, o: any = {}) =>
  new G.Response(JSON.stringify(x), { ...o, headers: { "content-type": "application/json", ...o.headers } })

G.Request = class {}

G.Blob = class {
  size = 0
  type: string
  constructor(
    public parts: any[] = [],
    o: any = {},
  ) {
    this.type = o.type ?? ""
    for (const p of parts) this.size += p?.length ?? p?.byteLength ?? 0
  }
  async text() {
    return this.parts.join("")
  }
  async arrayBuffer() {
    return new TextEncoder().encode(this.parts.join("")).buffer
  }
}

G.File = class extends G.Blob {
  constructor(
    p: any,
    public name: string,
    o: any,
  ) {
    super(p, o)
  }
}
