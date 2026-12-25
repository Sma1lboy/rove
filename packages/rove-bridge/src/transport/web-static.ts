import { createHash } from "node:crypto"
import type { Stats } from "node:fs"
import { readdir, stat } from "node:fs/promises"
import { extname, join, resolve, sep } from "node:path"
import { promisify } from "node:util"
import { brotliCompress, gzip, constants as zlibConstants } from "node:zlib"

const gzipAsync = promisify(gzip)
const brotliAsync = promisify(brotliCompress)

export interface WebRoot {
  readonly root: string
}

const BASE_HEADERS: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
}

const previewFrames = (req: Request): string => {
  const { protocol, hostname } = new URL(req.url)
  const plain = protocol === "http:" && req.headers.get("x-forwarded-proto") !== "https"
  return plain && /^[a-z0-9.-]+$/.test(hostname) ? ` http://${hostname}:*` : ""
}

const csp = (req: Request, relay?: string, ancestors: readonly string[] = []): string => {
  const connect = relay ? `'self' ${relay} ${relay.replace(/^http/, "ws")}` : "'self'"
  const embedders = ancestors.length ? `'self' ${ancestors.join(" ")}` : "'none'"
  return `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' https:; connect-src ${connect}; worker-src 'self' blob:; frame-src https: http://localhost:* http://127.0.0.1:*${previewFrames(req)} 'self' blob:; frame-ancestors ${embedders}; base-uri 'none'; form-action 'none'`
}

export const FRAME_CSP: Readonly<Record<string, string>> = {
  "/widget-frame.html":
    "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; worker-src blob:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
  "/artifact-frame.html":
    "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:; style-src 'unsafe-inline' data:; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
}

export function relayHeadersFile(): string {
  const rule = (path: string, headers: Readonly<Record<string, string>>): string =>
    `${path}\n${Object.entries(headers)
      .map(([name, value]) => `  ${name}: ${value}\n`)
      .join("")}`
  const policy = (paths: readonly string[], value: string): string[] =>
    paths.map((path) => rule(path, { "Content-Security-Policy": value }))
  return [
    rule("/*", BASE_HEADERS),
    ...policy(["/", "/index", "/index.html"], "frame-ancestors 'none'"),
    ...Object.entries(FRAME_CSP).flatMap(([path, value]) => policy([path, path.replace(/\.html$/, "")], value)),
  ].join("\n")
}

const COMPRESSIBLE = new Set([".html", ".js", ".mjs", ".css", ".json", ".svg", ".map", ".txt", ".wasm", ".webmanifest"])

const MAX_CACHE_ENTRIES = 256
const MAX_CACHE_BYTES = 32 * 1024 * 1024
const MAX_RAW_STATIC_BYTES = 4 * 1024 * 1024
const PREWARM_CONCURRENCY = 6
const WALK_MAX_DEPTH = 4

interface CachedAsset {
  readonly raw: Uint8Array
  readonly gz: Uint8Array | null
  readonly br: Uint8Array | null
  readonly etag: string
  readonly contentType: string
  readonly compressible: boolean
  readonly mtimeMs: number
  readonly size: number
  readonly bytes: number
}

const assets = new Map<string, CachedAsset>()
const inflight = new Map<string, Promise<CachedAsset>>()
let cachedBytes = 0

function evictIfNeeded(): void {
  while (assets.size > MAX_CACHE_ENTRIES || cachedBytes > MAX_CACHE_BYTES) {
    const oldest = assets.entries().next().value
    if (!oldest) break
    assets.delete(oldest[0])
    cachedBytes -= oldest[1].bytes
  }
}

function storeAsset(path: string, asset: CachedAsset): void {
  const prev = assets.get(path)
  if (prev) {
    assets.delete(path)
    cachedBytes -= prev.bytes
  }
  assets.set(path, asset)
  cachedBytes += asset.bytes
  evictIfNeeded()
}

function touchAsset(path: string, asset: CachedAsset): CachedAsset {
  assets.delete(path)
  assets.set(path, asset)
  return asset
}

async function buildAsset(path: string, st: Stats): Promise<CachedAsset> {
  const file = Bun.file(path)
  const raw = await file.bytes()
  const ext = extname(path).toLowerCase()
  const compressible = COMPRESSIBLE.has(ext)
  let gz: Uint8Array | null = null
  let br: Uint8Array | null = null
  if (compressible) {
    const mode = ext === ".wasm" ? zlibConstants.BROTLI_MODE_GENERIC : zlibConstants.BROTLI_MODE_TEXT
    const [gzBuf, brBuf] = await Promise.all([
      gzipAsync(raw, { level: 6 }),
      brotliAsync(raw, {
        params: {
          [zlibConstants.BROTLI_PARAM_QUALITY]: 6,
          [zlibConstants.BROTLI_PARAM_MODE]: mode,
        },
      }),
    ])
    gz = new Uint8Array(gzBuf)
    br = new Uint8Array(brBuf)
  }
  const etag = `"${createHash("sha256").update(raw).digest("base64url").slice(0, 16)}"`
  const bytes = raw.byteLength + (gz?.byteLength ?? 0) + (br?.byteLength ?? 0)
  const asset: CachedAsset = {
    raw,
    gz,
    br,
    etag,
    contentType: file.type,
    compressible,
    mtimeMs: st.mtimeMs,
    size: st.size,
    bytes,
  }
  if (bytes <= MAX_CACHE_BYTES / 2) storeAsset(path, asset)
  return asset
}

async function loadAsset(path: string, preStat?: Stats): Promise<CachedAsset> {
  const s = preStat ?? (await stat(path))
  const hit = assets.get(path)
  if (hit && hit.mtimeMs === s.mtimeMs && hit.size === s.size) return touchAsset(path, hit)
  const key = `${path}:${s.mtimeMs}:${s.size}`
  const pending = inflight.get(key)
  if (pending) return pending
  const work = buildAsset(path, s).finally(() => {
    if (inflight.get(key) === work) inflight.delete(key)
  })
  inflight.set(key, work)
  return work
}

async function collectFiles(dir: string, depth: number, out: string[]): Promise<void> {
  let entries: import("node:fs").Dirent[]
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (depth < WALK_MAX_DEPTH) await collectFiles(full, depth + 1, out)
    } else if (entry.isFile()) {
      out.push(full)
    }
  }
}

export async function prewarmWebFiles(web: WebRoot): Promise<void> {
  const root = resolve(web.root)
  const index = resolve(root, "index.html")
  if (!(await Bun.file(index).exists())) return
  const all: string[] = []
  await collectFiles(root, 0, all)
  const queue = all.filter(
    (file) => COMPRESSIBLE.has(extname(file).toLowerCase()) || file.startsWith(resolve(root, "assets") + sep),
  )
  let cursor = 0
  const worker = async (): Promise<void> => {
    while (cursor < queue.length) {
      const target = queue[cursor++] as string
      try {
        const s = await stat(target)
        if (!s.isFile()) continue
        if (!COMPRESSIBLE.has(extname(target).toLowerCase()) && s.size > MAX_RAW_STATIC_BYTES) continue
        await loadAsset(target, s)
      } catch {}
    }
  }
  await Promise.all(Array.from({ length: Math.min(PREWARM_CONCURRENCY, queue.length) }, worker))
}

export function clearWebStaticCache(): void {
  assets.clear()
  inflight.clear()
  packedOnce.clear()
  cachedBytes = 0
}

const NO_STORE = { "Cache-Control": "no-store" }
const missing = () => new Response("not found\n", { status: 404, headers: NO_STORE })

function acceptsEncoding(header: string, encoding: string): boolean {
  return header.split(",").some((part) => {
    const [name, ...params] = part.trim().toLowerCase().split(";")
    return name.trim() === encoding && !params.some((p) => /^\s*q=0(\.0*)?\s*$/.test(p))
  })
}

function etagMatches(ifNoneMatch: string | null, etag: string): boolean {
  if (!ifNoneMatch) return false
  if (ifNoneMatch.trim() === "*") return true
  return ifNoneMatch.split(",").some((part) => {
    const token = part.trim()
    return token === etag || token === `W/${etag}`
  })
}

function buildResponse(
  req: Request,
  asset: CachedAsset,
  security: Readonly<Record<string, string>>,
  cacheControl: string,
  fromRam: boolean,
  startMs: number,
): Response {
  const headers: Record<string, string> = {
    ...security,
    "Content-Type": asset.contentType,
    "Cache-Control": cacheControl,
    ETag: asset.etag,
  }
  if (asset.compressible) headers.Vary = "Accept-Encoding"
  if (etagMatches(req.headers.get("if-none-match"), asset.etag)) {
    headers["Server-Timing"] =
      `static;desc="${fromRam ? "ram-304" : "disk"}";dur=${(performance.now() - startMs).toFixed(2)}`
    return new Response(null, { status: 304, headers })
  }
  let body: Uint8Array = asset.raw
  let desc = fromRam ? "ram-raw" : "disk"
  if (asset.compressible) {
    const enc = req.headers.get("accept-encoding") ?? ""
    if (asset.br && acceptsEncoding(enc, "br")) {
      headers["Content-Encoding"] = "br"
      body = asset.br
      if (fromRam) desc = "ram-br"
    } else if (asset.gz && acceptsEncoding(enc, "gzip")) {
      headers["Content-Encoding"] = "gzip"
      body = asset.gz
      if (fromRam) desc = "ram-gz"
    }
  }
  headers["Server-Timing"] = `static;desc="${desc}";dur=${(performance.now() - startMs).toFixed(2)}`
  return new Response(req.method === "HEAD" ? null : (body as BodyInit), { headers })
}

const PACKED = /^\/packed(\/(?:relay-client\/)?assets\/\w[\w.-]*?)(\.gz)?$/

const packedOnce = new Map<string, { readonly of: string; readonly gz: Promise<Uint8Array | null> }>()

async function packedFile(path: string): Promise<Uint8Array | null> {
  const st = await stat(path)
  const of = `${st.mtimeMs}:${st.size}`
  const known = packedOnce.get(path)
  if (known?.of === of) return known.gz
  const gz = loadAsset(path, st).then((asset) => asset.gz)
  packedOnce.set(path, { of, gz })
  gz.catch(() => packedOnce.delete(path))
  return gz
}

async function servePacked(root: string, req: Request, path: string, gz: boolean): Promise<Response> {
  const file = resolve(root, `.${path}`)
  const body = await (gz ? packedFile(file) : loadAsset(file).then((asset) => asset.raw)).catch(() => null)
  if (!body) return missing()
  const headers = { ...BASE_HEADERS, ...NO_STORE, "Content-Type": "application/octet-stream" }
  const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.get("range") ?? "")
  if (!range) return new Response(body as BodyInit, { headers })
  const [from, to] = [Number(range[1]), Math.min(Number(range[2]), body.byteLength - 1)]
  if (from > to) return new Response(null, { status: 416, headers })
  return new Response(body.subarray(from, to + 1) as BodyInit, {
    status: 206,
    headers: { ...headers, "Content-Range": `bytes ${from}-${to}/${body.byteLength}` },
  })
}

export async function serveWebFile(
  web: WebRoot,
  req: Request,
  relay?: string,
  ancestors?: readonly string[],
): Promise<Response | null> {
  if (req.method !== "GET" && req.method !== "HEAD") return null
  const startMs = performance.now()
  const root = resolve(web.root)
  let pathname: string
  try {
    pathname = decodeURIComponent(new URL(req.url).pathname)
  } catch {
    return new Response("bad path\n", { status: 400 })
  }
  const packed = PACKED.exec(pathname)
  if (packed?.[1]) return servePacked(root, req, packed[1], packed[2] !== undefined)
  const target = resolve(root, `.${pathname}`)
  if (target !== root && !target.startsWith(root + sep)) return missing()

  const assetsPrefix = resolve(root, "assets") + sep
  const isAssetPath = target.startsWith(assetsPrefix)
  if (isAssetPath) {
    const cached = assets.get(target)
    if (cached) {
      return buildResponse(
        req,
        touchAsset(target, cached),
        { ...BASE_HEADERS, "Content-Security-Policy": csp(req, relay, ancestors) },
        "public, max-age=31536000, immutable",
        true,
        startMs,
      )
    }
  }

  const targetStat = await stat(target).catch(() => null)
  const isFile = targetStat?.isFile() === true
  let path = target
  let fileStat = targetStat
  if (!isFile) {
    if (pathname.startsWith("/assets/")) return missing()
    path = resolve(root, "index.html")
    fileStat = await stat(path).catch(() => null)
    if (!fileStat?.isFile()) return new Response("web client not built\n", { status: 503, headers: NO_STORE })
  }

  const cache = isAssetPath ? "public, max-age=31536000, immutable" : "no-cache"
  const security =
    isFile && pathname.startsWith("/relay/")
      ? BASE_HEADERS
      : {
          ...BASE_HEADERS,
          "Content-Security-Policy": (isFile && FRAME_CSP[pathname]) || csp(req, relay, ancestors),
        }

  const cached = assets.get(path)
  const fromRam =
    cached !== undefined && fileStat !== null && cached.mtimeMs === fileStat.mtimeMs && cached.size === fileStat.size
  const asset = fromRam ? touchAsset(path, cached) : await loadAsset(path, fileStat ?? undefined)
  return buildResponse(req, asset, security, cache, fromRam, startMs)
}
