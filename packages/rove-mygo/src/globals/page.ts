import { host } from "./host.ts"
const G = globalThis as any

G.open = (u: any) => {
  host("open", new G.URL(u, G.location.href).href)
  return null
}

G.navigator = {
  language: G.__lang ?? "en",
  languages: [G.__lang ?? "en"],
  userAgent: "Mozilla/5.0 (Macintosh) MyGo",
  platform: "MacIntel",
  onLine: true,
  maxTouchPoints: 0,
  permissions: { query: async () => ({ state: "denied", addEventListener() {} }) },
  vibrate() {},
}

G.history = { state: null, length: 1, pushState() {}, replaceState() {}, back() {}, forward() {}, go() {} }

G.structuredClone = (x: any) => JSON.parse(JSON.stringify(x))

G.crypto = {
  getRandomValues: (a: any) => {
    const bytes = G.__random(a.byteLength)
    new Uint8Array(a.buffer, a.byteOffset, a.byteLength).set(bytes)
    return a
  },
  randomUUID: () =>
    "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
      (+c ^ (G.crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (+c / 4)))).toString(16),
    ),
}

G.BroadcastChannel = class {
  postMessage() {}
  close() {}
  addEventListener() {}
  removeEventListener() {}
}

G.Worker = class {
  constructor() {
    throw new Error("Worker is not available")
  }
}

G.Audio = class {
  play() {
    return Promise.resolve()
  }
  pause() {}
  addEventListener() {}
  load() {}
}

G.Image = class {
  onload: any
  set src(_: any) {
    G.queueMicrotask(() => this.onload?.())
  }
  decode() {
    return Promise.resolve()
  }
}

G.scrollTo = () => {}

G.CSS = { supports: () => false, escape: (s: string) => String(s).replace(/[^\w-]/g, "\\$&") }

G.devicePixelRatio = 2
;[G.innerWidth, G.innerHeight] = G.__size ?? [1440, 900]

G.isSecureContext = true

G.screen = { width: 1512, height: 982, orientation: { type: "landscape-primary", addEventListener() {} } }

G.IntersectionObserver = class {
  constructor(public fn: any) {}
  observe(el: any) {
    G.queueMicrotask(() => this.fn([{ target: el, isIntersecting: true, intersectionRatio: 1 }], this))
  }
  unobserve() {}
  disconnect() {}
}
