import type { ClientCache } from "../relay-cache.ts"
import type { RelayTransport } from "../relay-transport.ts"

export interface OpenManifest {
  readonly script: string
  readonly css: string
  readonly files: Readonly<Record<string, readonly [size: number, sha256: string]>>
}

export class DamagedFile extends Error {}
class NotThere extends Error {}

const FIRST_PART = 32 * 1024
const LEAST_PART = 8 * 1024
const MOST_PART = 256 * 1024
const PART_MS = 250
const RETRY_MS = [1000, 3000, 10_000]
const GZIP = [0x1f, 0x8b]

const body = async (res: Response): Promise<Uint8Array> => new Uint8Array(await res.arrayBuffer())
const isPage = (res: Response): boolean => res.ok && (res.headers.get("content-type") ?? "").includes("text/html")
const hex = (bytes: ArrayBuffer): string =>
  Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("")

export async function unpack(packed: Uint8Array, size: number): Promise<Uint8Array> {
  const out = new Uint8Array(size)
  const reader = new Blob([packed as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip")).getReader()
  let at = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return out.subarray(0, at)
    if (at + value.byteLength > size) {
      void reader.cancel().catch(() => {})
      throw new Error("larger than it should be")
    }
    out.set(value, at)
    at += value.byteLength
  }
}

export async function keepOnly(cache: ClientCache | null, keys: ReadonlySet<string>): Promise<void> {
  if (!cache) return
  try {
    for (const req of await cache.keys()) if (!keys.has(new URL(req.url).pathname)) await cache.delete(req)
  } catch {}
}

interface Job {
  readonly path: string
  readonly parts: Uint8Array[]
  at: number
  failures: number
  readonly done: (bytes: Uint8Array) => void
  readonly fail: (err: unknown) => void
}

export interface OpenFiles {
  readonly keys: ReadonlySet<string>
  whole(path: string): Promise<Uint8Array>
  slowly(path: string): Promise<Uint8Array>
  kept(path: string): Promise<boolean>
}

export function openFiles(opts: {
  readonly transport: Pick<RelayTransport, "fetch">
  readonly cache: ClientCache | null
  readonly manifest: OpenManifest
  readonly unpacks?: boolean
  readonly wait?: (ms: number) => Promise<void>
}): OpenFiles {
  const { transport, cache, manifest } = opts
  const unpacks = opts.unpacks ?? typeof DecompressionStream === "function"
  const wait = opts.wait ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)))
  const packed = (path: string) => unpacks && (path === manifest.script || path === manifest.css)
  const keyOf = (path: string) => `/packed${path}${packed(path) ? ".gz" : ""}`
  const jobs = new Set<Job>()
  let part = FIRST_PART
  let quickest = Number.POSITIVE_INFINITY
  let running = false

  const check = async (path: string, raw: Uint8Array): Promise<Uint8Array> => {
    const [size, sha256] = manifest.files[path] ?? [0, ""]
    const bytes = packed(path) && GZIP.every((b, i) => raw[i] === b) ? await unpack(raw, size) : raw
    if (bytes.byteLength !== size) throw new Error(`${bytes.byteLength} bytes, not ${size}`)
    if (hex(await crypto.subtle.digest("SHA-256", bytes as BufferSource)) !== sha256)
      throw new Error("not the same file")
    return bytes
  }

  const fromOlderBridge = async (path: string): Promise<Uint8Array> => {
    const res = await transport.fetch(path)
    if (!res.ok) throw new NotThere(`${path}: HTTP ${res.status}`)
    return body(res)
  }

  const take = async (path: string, get: () => Promise<Uint8Array>): Promise<Uint8Array> => {
    if (!manifest.files[path]) throw new Error(`${path} is not in this version`)
    const key = keyOf(path)
    let kept = await cache?.match(key).catch(() => undefined)
    for (let again = false; ; again = true) {
      const raw = kept ? await body(kept).catch(() => new Uint8Array()) : await get()
      try {
        const bytes = await check(path, raw)
        if (!kept) void cache?.put(key, new Response(raw as BodyInit)).catch(() => {})
        return bytes
      } catch (err) {
        if (kept) await cache?.delete(key).catch(() => {})
        kept = undefined
        if (again) throw new DamagedFile(`${path}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
  }

  const fetchPart = async (job: Job): Promise<void> => {
    const size = manifest.files[job.path]?.[0] ?? 0
    const to = Math.min(size, job.at + part)
    const began = performance.now()
    const res = await transport.fetch(keyOf(job.path), { headers: { Range: `bytes=${job.at}-${to - 1}` } })
    if (isPage(res)) {
      job.parts.splice(0, job.parts.length, await fromOlderBridge(job.path))
      job.at = size
    } else {
      if (res.status !== 206) throw new NotThere(`${job.path}: HTTP ${res.status}`)
      const bytes = await body(res)
      if (bytes.byteLength !== to - job.at) throw new NotThere(`${job.path}: a part came back short`)
      const took = Math.max(1, performance.now() - began)
      quickest = Math.min(quickest, took)
      if (bytes.byteLength === part) {
        const next = (part * (quickest + PART_MS)) / took
        part = Math.round(Math.min(MOST_PART, part * 2, Math.max(LEAST_PART, next)))
      }
      job.parts.push(bytes)
      job.at = to
    }
    if (job.at < size) return
    jobs.delete(job)
    job.done(await body(new Response(new Blob(job.parts as BlobPart[]))))
  }

  const run = async (): Promise<void> => {
    if (running) return
    running = true
    const left = (job: Job) => (manifest.files[job.path]?.[0] ?? 0) - job.at
    while (jobs.size > 0) {
      const job = [...jobs].reduce((a, b) => ((b.failures - a.failures || left(b) - left(a)) < 0 ? b : a))
      try {
        await fetchPart(job)
        job.failures = 0
      } catch (err) {
        if (err instanceof NotThere) {
          jobs.delete(job)
          job.fail(err)
        } else await wait(RETRY_MS[Math.min(job.failures++, RETRY_MS.length - 1)] as number)
      }
    }
    running = false
  }

  const inParts = (path: string): Promise<Uint8Array> =>
    new Promise((done, fail) => {
      jobs.add({ path, parts: [], at: 0, failures: 0, done, fail })
      void run()
    })

  return {
    keys: new Set(Object.keys(manifest.files).map(keyOf)),
    whole: (path) =>
      take(path, async () => {
        const res = await transport.fetch(keyOf(path))
        if (isPage(res)) return fromOlderBridge(path)
        if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`)
        return body(res)
      }),
    slowly: (path) => take(path, () => inParts(path)),
    kept: async (path) => (await cache?.match(keyOf(path)).catch(() => undefined)) !== undefined,
  }
}

const TYPES: Readonly<Record<string, string>> = {
  png: "image/png",
  webp: "image/webp",
  wav: "audio/wav",
  woff2: "font/woff2",
}

export function lateUrls(files: Pick<OpenFiles, "slowly">) {
  const ready = new Map<string, string>()
  const asked = new Map<string, Promise<string>>()
  return {
    ready,
    url(path: string): Promise<string> {
      const known = asked.get(path)
      if (known) return known
      const asking = files.slowly(path).then((bytes) => {
        const type = TYPES[path.split(".").at(-1) ?? ""] ?? "application/octet-stream"
        const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }))
        ready.set(path, url)
        return url
      })
      asked.set(path, asking)
      asking.catch(() => asked.delete(path))
      return asking
    },
  }
}

export type LateUrls = ReturnType<typeof lateUrls>
