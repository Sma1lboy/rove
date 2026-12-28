import { createHash, randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const page = (name: string) => readFileSync(join(here, name), "utf8")

export const ACCOUNTS = [
  { email: "dev@shelf.test", password: "correct-horse", publisher: true },
  { email: "reader@shelf.test", password: "battery-staple", publisher: false },
]
export interface Options {
  popup?: boolean
  beforeunload?: boolean
}
const IMAGES = {
  icon: { width: 128, height: 128, max: 1 },
  screenshots: { width: 1280, height: 800, max: 5 },
  tile: { width: 440, height: 280, max: 1 },
} as const
type Slot = keyof typeof IMAGES
interface Stored {
  name: string
  sha256: string
  bytes: number
}
const blank = () => ({
  item: null as null | { id: string; status: "draft" | "pending"; package: Stored },
  listing: {
    en: { description: "" },
    "zh-CN": { description: "" },
    category: "",
    homepage: "",
  } as Record<string, any>,
  images: { icon: [], screenshots: [], tile: [] } as Record<Slot, Stored[]>,
  privacy: { purpose: "", data: [] as string[], certified: [] as string[], policy: "" },
  events: [] as string[],
})

async function body(req: IncomingMessage) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const c of req) {
    size += (c as Buffer).length
    if (size > 20_000_000) throw Error("too large")
    chunks.push(c as Buffer)
  }
  return Buffer.concat(chunks)
}

export async function startPublishSite(port = 0, options: Options = {}) {
  const opts = { popup: true, beforeunload: false, ...options }
  let state = blank()
  let codes = new Map<string, { email: string; fresh: boolean }>()
  let sessions = new Map<string, { email: string; fresh: boolean }>()
  let auth = "",
    store = ""
  const log = (event: string) => void state.events.push(event)
  const json = (res: ServerResponse, value: unknown, status = 200) => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" })
    res.end(JSON.stringify(value))
  }
  const html = (res: ServerResponse, name: string) => {
    const config = JSON.stringify({ auth, store, beforeunload: opts.beforeunload })
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" })
    res.end(page(name).replace("/*CONFIG*/", `window.CONFIG=${config}`))
  }
  const missing = () => {
    const out: string[] = []
    if (!state.item) return ["package"]
    if (!state.listing.en.description) out.push("English description")
    if (!state.listing.category) out.push("category")
    if (!state.images.icon.length) out.push("icon")
    if (!state.images.screenshots.length) out.push("screenshot")
    if (!state.privacy.purpose) out.push("single purpose")
    if (state.privacy.certified.length < 2) out.push("certifications")
    if (!/^https:\/\//.test(state.privacy.policy)) out.push("privacy policy URL")
    return out
  }

  const authSite = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url!, auth)
      if (req.method === "POST" && url.pathname === "/verify") {
        const { email, password, mode } = JSON.parse((await body(req)).toString())
        const hit = ACCOUNTS.find((a) => a.email === email && a.password === password)
        if (!hit) {
          log(`signin:wrong-password`)
          return json(res, { error: "Wrong password. Try again." }, 401)
        }
        log(`signin:${mode}:${email}`)
        const code = randomUUID()
        codes.set(code, { email, fresh: mode === "popup" })
        return json(res, { code })
      }
      if (req.method === "POST" && url.pathname === "/event") {
        log("page:" + (await body(req)).toString().slice(0, 60))
        return json(res, {})
      }
      if (url.pathname === "/signin") return html(res, "signin.html")
      json(res, { error: "not found" }, 404)
    })().catch((e) => json(res, { error: String(e) }, 400))
  })

  const storeSite = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url!, store)
      const path = url.pathname
      if (path === "/__state") return json(res, { ...state, missing: missing() })
      if (path === "/__reset" && req.method === "POST") {
        state = blank()
        codes = new Map()
        sessions = new Map()
        return json(res, { ok: true })
      }
      const sid = /(?:^|; )sid=([\w-]+)/.exec(req.headers.cookie ?? "")?.[1] ?? ""
      const session = sessions.get(sid)
      const accept = (code: string) => {
        const grant = codes.get(code)
        codes.delete(code)
        if (!grant) return false
        const id = randomUUID()
        sessions.set(id, grant)
        res.setHeader("set-cookie", `sid=${id}; Path=/; HttpOnly; SameSite=Lax`)
        return true
      }
      if (path === "/callback") {
        const ok = accept(url.searchParams.get("code") ?? "")
        res.writeHead(302, { location: ok ? "/" : "/?signin=failed" })
        return res.end()
      }
      if (req.method === "GET" && !path.startsWith("/api/")) {
        if (!session) {
          res.writeHead(302, { location: `${auth}/signin?mode=page` })
          return res.end()
        }
        return html(res, "store.html")
      }
      if (req.method === "POST" && req.headers.origin !== store) return json(res, { error: "origin" }, 403)
      if (path === "/api/refresh") {
        const { code } = JSON.parse((await body(req)).toString())
        return accept(code) ? json(res, { ok: true }) : json(res, { error: "code" }, 401)
      }
      if (!session) return json(res, { error: "signed out" }, 401)
      if (path === "/api/me") return json(res, { email: session.email, state, missing: missing() })
      if (!ACCOUNTS.find((a) => a.email === session.email)?.publisher)
        return json(res, { error: "This account is not a publisher." }, 403)
      if (state.item?.status === "pending") return json(res, { error: "This item is in review." }, 409)
      const store_ = async () => {
        const data = await body(req)
        const name = decodeURIComponent(String(req.headers["x-file-name"] ?? ""))
        return { data, file: { name, bytes: data.length, sha256: createHash("sha256").update(data).digest("hex") } }
      }
      if (path === "/api/package") {
        const { data, file } = await store_()
        if (data.readUInt32BE(0) !== 0x504b0304) return json(res, { error: "That file is not a ZIP." }, 400)
        await new Promise((r) => setTimeout(r, 900))
        state.item = { id: "shelf-" + file.sha256.slice(0, 12), status: "draft", package: file }
        log("upload:package")
        return json(res, { state, missing: missing() })
      }
      if (path === "/api/image") {
        const slot = url.searchParams.get("slot") as Slot
        const rule = Object.hasOwn(IMAGES, slot) ? IMAGES[slot] : undefined
        if (!rule) return json(res, { error: "slot" }, 400)
        const { data, file } = await store_()
        const png = data.length > 24 && data.readUInt32BE(0) === 0x89504e47
        if (!png || data.readUInt32BE(16) !== rule.width || data.readUInt32BE(20) !== rule.height)
          return json(res, { error: `Use a ${rule.width}×${rule.height} PNG.` }, 400)
        if (state.images[slot].length >= rule.max) return json(res, { error: `At most ${rule.max}.` }, 400)
        state.images[slot].push(file)
        log(`upload:${slot}`)
        return json(res, { state, missing: missing() })
      }
      if (path === "/api/save") {
        const { listing, privacy } = JSON.parse((await body(req)).toString())
        if (listing) state.listing = listing
        if (privacy) state.privacy = privacy
        log("save")
        return json(res, { state, missing: missing() })
      }
      if (path === "/api/submit") {
        if (missing().length) return json(res, { error: "Missing: " + missing().join(", ") }, 400)
        if (opts.popup && !session.fresh) {
          log("submit:needs-signin")
          return json(res, { error: "reauth" }, 401)
        }
        state.item!.status = "pending"
        log("submit:done")
        return json(res, { state, missing: [] })
      }
      json(res, { error: "not found" }, 404)
    })().catch((e) => json(res, { error: String(e) }, 400))
  })

  const listen = (s: typeof authSite, host: string, p: number) =>
    new Promise<number>((ok, bad) => s.once("error", bad).listen(p, host, () => ok((s.address() as AddressInfo).port)))
  store = `http://127.0.0.1:${await listen(storeSite, "127.0.0.1", port)}`
  auth = `http://localhost:${await listen(authSite, "localhost", port && port + 1)}`
  return {
    store,
    auth,
    get state() {
      return { ...state, missing: missing() }
    },
    close() {
      for (const s of [storeSite, authSite]) {
        s.close()
        s.closeAllConnections()
      }
    },
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const s = await startPublishSite(Number(process.env.PORT ?? 4810), {
    popup: !process.argv.includes("--no-popup"),
    beforeunload: process.argv.includes("--beforeunload"),
  })
  console.log(`Store    ${s.store}\nAccounts ${s.auth}\nState    ${s.store}/__state\nSign in  ${ACCOUNTS[0].email} / ${ACCOUNTS[0].password}`)
}
