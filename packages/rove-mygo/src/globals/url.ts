const G = globalThis as any

class Params {
  m: [string, string][] = []
  constructor(s: any = "") {
    if (typeof s === "string") {
      for (const x of s.replace(/^\?/, "").split("&"))
        if (x) {
          const [k, ...v] = x.split("=")
          this.m.push([dec(k!), dec(v.join("="))])
        }
    } else for (const [k, v] of s[Symbol.iterator] ? s : Object.entries(s)) this.m.push([k, String(v)])
  }
  get(k: string) {
    return this.m.find((x) => x[0] === k)?.[1] ?? null
  }
  getAll(k: string) {
    return this.m.filter((x) => x[0] === k).map((x) => x[1])
  }
  has(k: string) {
    return this.get(k) !== null
  }
  set(k: string, v: any) {
    this.delete(k)
    this.m.push([k, String(v)])
  }
  append(k: string, v: any) {
    this.m.push([k, String(v)])
  }
  delete(k: string) {
    this.m = this.m.filter((x) => x[0] !== k)
  }
  toString() {
    return this.m.map((x) => x.map(encodeURIComponent).join("=")).join("&")
  }
  [Symbol.iterator]() {
    return this.m[Symbol.iterator]()
  }
  entries() {
    return this[Symbol.iterator]()
  }
  keys() {
    return this.m.map((x) => x[0]).values()
  }
  forEach(f: any) {
    for (const [k, v] of this.m) f(v, k)
  }
  get size() {
    return this.m.length
  }
}

const dec = (s: string) => {
  try {
    return decodeURIComponent(s.replace(/\+/g, " "))
  } catch {
    return s
  }
}

G.URLSearchParams = Params

G.URL = class U {
  protocol = ""
  host = ""
  pathname = "/"
  hash = ""
  searchParams: Params
  username = ""
  password = ""
  constructor(u: any, base?: any) {
    u = String(u)
    let m = /^([a-z][\w+.-]*:)(?:\/\/([^/?#]*))?([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(u)
    if (!m) {
      if (base === undefined) throw new TypeError(`Invalid URL: ${u}`)
      const b = new U(base)
      const abs = u.startsWith("//")
        ? b.protocol + u
        : u.startsWith("/")
          ? `${b.protocol}//${b.host}${u}`
          : /^[?#]/.test(u)
            ? `${b.protocol}//${b.host}${b.pathname}${u[0] === "#" ? b.search : ""}${u}`
            : `${b.protocol}//${b.host}${b.pathname.replace(/[^/]*$/, "")}${u}`
      m = /^([a-z][\w+.-]*:)(?:\/\/([^/?#]*))?([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(abs)!
    }
    this.protocol = m[1]!.toLowerCase()
    this.host = m[2] ?? ""
    const parts: string[] = []
    if (m[2] !== undefined) {
      for (const p of (m[3] || "/").split("/").slice(1)) p === ".." ? parts.pop() : p !== "." && parts.push(p)
      this.pathname = `/${parts.join("/")}`
    } else this.pathname = m[3]!
    this.searchParams = new Params(m[4] ?? "")
    this.hash = m[5] ?? ""
  }
  get search() {
    const s = this.searchParams.toString()
    return s ? `?${s}` : ""
  }
  set search(v: string) {
    this.searchParams = new Params(v)
  }
  get hostname() {
    return this.host.replace(/:\d+$/, "")
  }
  get port() {
    return /:(\d+)$/.exec(this.host)?.[1] ?? ""
  }
  get origin() {
    return `${this.protocol}//${this.host}`
  }
  get href() {
    return `${this.protocol}${this.host || /^(https?|wss?|file):$/.test(this.protocol) ? "//" : ""}${this.host}${this.pathname}${this.search}${this.hash}`
  }
  toString() {
    return this.href
  }
  toJSON() {
    return this.href
  }
  static canParse(u: any, b?: any) {
    try {
      new U(u, b)
      return true
    } catch {
      return false
    }
  }
  static createObjectURL() {
    return "blob:x"
  }
  static revokeObjectURL() {}
}

G.location = Object.assign(new G.URL(G.__url || `http://demo/?${G.__query ?? ""}`), {
  reload() {},
  assign() {},
  replace() {},
})

export {}
