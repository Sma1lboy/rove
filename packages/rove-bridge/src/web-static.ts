import { stat } from "node:fs/promises"
import { extname, resolve, sep } from "node:path"
import { gzipSync } from "node:zlib"

export interface WebRoot {
  readonly root: string
}

const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self'; frame-src https: http://localhost:* http://127.0.0.1:* 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
}

const COMPRESSIBLE = new Set([".html", ".js", ".mjs", ".css", ".json", ".svg", ".map", ".txt"])

const gzipped = new Map<string, { mtimeMs: number; size: number; body: Uint8Array }>()

async function gzipFile(path: string): Promise<Uint8Array> {
  const s = await stat(path)
  const hit = gzipped.get(path)
  if (hit && hit.mtimeMs === s.mtimeMs && hit.size === s.size) return hit.body
  const body = gzipSync(await Bun.file(path).bytes())
  gzipped.set(path, { mtimeMs: s.mtimeMs, size: s.size, body })
  return body
}

export async function serveWebFile(web: WebRoot, req: Request): Promise<Response | null> {
  if (req.method !== "GET" && req.method !== "HEAD") return null
  const root = resolve(web.root)
  let pathname: string
  try {
    pathname = decodeURIComponent(new URL(req.url).pathname)
  } catch {
    return new Response("bad path\n", { status: 400 })
  }
  const target = resolve(root, `.${pathname}`)
  if (target !== root && !target.startsWith(root + sep)) return new Response("not found\n", { status: 404 })
  const isFile = await stat(target).then(
    (s) => s.isFile(),
    () => false,
  )
  let path = target
  if (!isFile) {
    if (pathname.startsWith("/assets/")) return new Response("not found\n", { status: 404 })
    path = resolve(root, "index.html")
    if (!(await Bun.file(path).exists())) return new Response("web client not built\n", { status: 503 })
  }
  const file = Bun.file(path)
  const cache = target.startsWith(resolve(root, "assets") + sep) ? "public, max-age=31536000, immutable" : "no-cache"
  const { "Content-Security-Policy": _, ...withoutCsp } = SECURITY_HEADERS
  const security = isFile && pathname.startsWith("/relay/") ? withoutCsp : SECURITY_HEADERS
  const headers: Record<string, string> = { ...security, "Content-Type": file.type, "Cache-Control": cache }
  if (!COMPRESSIBLE.has(extname(path))) return new Response(req.method === "HEAD" ? null : file, { headers })
  headers.Vary = "Accept-Encoding"
  if (!acceptsGzip(req.headers.get("accept-encoding") ?? "")) {
    return new Response(req.method === "HEAD" ? null : file, { headers })
  }
  headers["Content-Encoding"] = "gzip"
  return new Response(req.method === "HEAD" ? null : await gzipFile(path), { headers })
}

function acceptsGzip(header: string): boolean {
  return header.split(",").some((part) => {
    const [name, ...params] = part.trim().toLowerCase().split(";")
    return name.trim() === "gzip" && !params.some((p) => /^\s*q=0(\.0*)?\s*$/.test(p))
  })
}
