import { stat } from "node:fs/promises"
import { extname, resolve, sep } from "node:path"
import { promisify } from "node:util"
import { gzip } from "node:zlib"

const gzipAsync = promisify(gzip)

export interface WebRoot {
  readonly root: string
}

const BASE_HEADERS: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
}

const csp = (relay?: string): string => {
  const connect = relay ? `'self' ${relay} ${relay.replace(/^http/, "ws")}` : "'self'"
  return `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src ${connect}; worker-src 'self' blob:; frame-src https: http://localhost:* http://127.0.0.1:* 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`
}

export const WIDGET_FRAME_PATH = "/widget-frame.html"
export const WIDGET_FRAME_CSP =
  "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; worker-src blob:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'"

const COMPRESSIBLE = new Set([".html", ".js", ".mjs", ".css", ".json", ".svg", ".map", ".txt", ".wasm"])

const gzipped = new Map<string, { mtimeMs: number; size: number; body: Uint8Array }>()
const inflight = new Map<string, Promise<Uint8Array>>()

async function gzipFile(path: string): Promise<Uint8Array> {
  const s = await stat(path)
  const hit = gzipped.get(path)
  if (hit && hit.mtimeMs === s.mtimeMs && hit.size === s.size) return hit.body
  const key = `${path}:${s.mtimeMs}:${s.size}`
  const pending = inflight.get(key)
  if (pending) return pending
  const work = (async () => {
    const raw = await Bun.file(path).bytes()
    const body = new Uint8Array(await gzipAsync(raw))
    gzipped.set(path, { mtimeMs: s.mtimeMs, size: s.size, body })
    return body
  })().finally(() => {
    if (inflight.get(key) === work) inflight.delete(key)
  })
  inflight.set(key, work)
  return work
}

export async function prewarmWebFiles(web: WebRoot): Promise<void> {
  const root = resolve(web.root)
  const index = resolve(root, "index.html")
  if (!(await Bun.file(index).exists())) return
  const html = await Bun.file(index).text()
  const paths = [index]
  for (const match of html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) {
    const rel = match[1]
    if (!rel) continue
    const target = resolve(root, `.${rel}`)
    if (target.startsWith(root + sep) && COMPRESSIBLE.has(extname(target))) paths.push(target)
  }
  await Promise.allSettled(paths.map((p) => gzipFile(p)))
}

const NO_STORE = { "Cache-Control": "no-store" }
const missing = () => new Response("not found\n", { status: 404, headers: NO_STORE })

export async function serveWebFile(web: WebRoot, req: Request, relay?: string): Promise<Response | null> {
  if (req.method !== "GET" && req.method !== "HEAD") return null
  const root = resolve(web.root)
  let pathname: string
  try {
    pathname = decodeURIComponent(new URL(req.url).pathname)
  } catch {
    return new Response("bad path\n", { status: 400 })
  }
  const target = resolve(root, `.${pathname}`)
  if (target !== root && !target.startsWith(root + sep)) return missing()
  const isFile = await stat(target).then(
    (s) => s.isFile(),
    () => false,
  )
  let path = target
  if (!isFile) {
    if (pathname.startsWith("/assets/")) return missing()
    path = resolve(root, "index.html")
    if (!(await Bun.file(path).exists()))
      return new Response("web client not built\n", { status: 503, headers: NO_STORE })
  }
  const file = Bun.file(path)
  const cache = target.startsWith(resolve(root, "assets") + sep) ? "public, max-age=31536000, immutable" : "no-cache"
  const security =
    isFile && pathname.startsWith("/relay/")
      ? BASE_HEADERS
      : {
          ...BASE_HEADERS,
          "Content-Security-Policy": isFile && pathname === WIDGET_FRAME_PATH ? WIDGET_FRAME_CSP : csp(relay),
        }
  const headers: Record<string, string> = { ...security, "Content-Type": file.type, "Cache-Control": cache }
  if (!COMPRESSIBLE.has(extname(path))) return new Response(req.method === "HEAD" ? null : file, { headers })
  headers.Vary = "Accept-Encoding"
  if (!acceptsGzip(req.headers.get("accept-encoding") ?? "")) {
    return new Response(req.method === "HEAD" ? null : file, { headers })
  }
  headers["Content-Encoding"] = "gzip"
  return new Response(req.method === "HEAD" ? null : ((await gzipFile(path)) as BodyInit), { headers })
}

function acceptsGzip(header: string): boolean {
  return header.split(",").some((part) => {
    const [name, ...params] = part.trim().toLowerCase().split(";")
    return name.trim() === "gzip" && !params.some((p) => /^\s*q=0(\.0*)?\s*$/.test(p))
  })
}
