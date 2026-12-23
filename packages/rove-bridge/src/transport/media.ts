import { randomBytes } from "node:crypto"
import type { MediaBudget } from "./media-budget.ts"
import { BridgeError } from "./protocol.ts"

const PATH = /^\/media\/([\w-]{32})(?:\/|$)/
const PART_BYTES = 1024 * 1024
const TTL_MS = 12 * 60 * 60 * 1000
const MAX_GRANTS = 500

interface Part {
  readonly mime: string
  readonly size: number
  readonly version: string
  readonly base64: string
}
type ReadPart = (offset: number, length: number) => Promise<Part>

interface Grant {
  readonly key: string
  readonly credential: string
  readonly read: ReadPart
  expiresAt: number
}

export interface MediaFile {
  readonly url: string
  readonly mime: string
  readonly size: number
}

const HEADERS = {
  "Cache-Control": "private, no-cache",
  "Content-Security-Policy": "sandbox; default-src 'none'",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
} as const

export function rangeOf(header: string | null): { from: number; to: number } | { last: number } | null {
  const asked = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? "")
  if (!asked) return null
  const [, from = "", to = ""] = asked
  if (from === "") return to === "" ? null : { last: Number(to) }
  const range = { from: Number(from), to: to === "" ? Number.MAX_SAFE_INTEGER : Number(to) }
  return range.to < range.from ? null : range
}

export class MediaLinks {
  private readonly grants = new Map<string, Grant>()

  constructor(
    private readonly valid: (credential: string) => boolean = () => true,
    private readonly now: () => number = Date.now,
  ) {}

  async open(credential: string, taskId: string, path: string, read: ReadPart): Promise<MediaFile> {
    const { mime, size, version } = await read(0, 1)
    if (!/^(?:video|audio)\//.test(mime)) throw new BridgeError("NOT_PREVIEWABLE", `${path} is not a video or a sound`)
    const key = JSON.stringify([credential, taskId, path])
    const expiresAt = this.now() + TTL_MS
    let id = [...this.grants].find(([, grant]) => grant.key === key)?.[0]
    if (id !== undefined) this.grants.delete(id)
    id ??= randomBytes(24).toString("base64url")
    this.grants.set(id, { key, credential, read, expiresAt })
    const oldest = this.grants.keys().next().value
    if (this.grants.size > MAX_GRANTS && oldest !== undefined) this.grants.delete(oldest)
    const name = encodeURIComponent(path.slice(path.lastIndexOf("/") + 1))
    return { url: `/media/${id}/${name}?v=${encodeURIComponent(version)}`, mime, size }
  }

  revokeCredential(credential: string): void {
    for (const [id, grant] of this.grants) if (grant.credential === credential) this.grants.delete(id)
  }

  private live(id: string, grant: Grant): boolean {
    return this.grants.get(id) === grant && grant.expiresAt >= this.now() && this.valid(grant.credential)
  }

  async serve(req: Request, budget?: MediaBudget): Promise<Response | null> {
    const id = PATH.exec(new URL(req.url).pathname)?.[1]
    if (id === undefined) return null
    if (req.method !== "GET" && req.method !== "HEAD") return new Response("method\n", { status: 405 })
    const grant = this.grants.get(id)
    if (!grant && req.headers.has("referer")) return null
    if (!grant || !this.live(id, grant)) {
      this.grants.delete(id)
      return new Response("this link has ended\n", { status: 404, headers: { "Cache-Control": "no-store" } })
    }
    grant.expiresAt = this.now() + TTL_MS
    try {
      return await answer(req, (offset, length) => {
        if (!this.live(id, grant)) throw new BridgeError("NOT_FOUND", "this link has ended")
        const read = () => grant.read(offset, length)
        return budget ? budget.spend(read) : read()
      })
    } catch (err) {
      const code = err instanceof BridgeError ? err.code : ""
      return new Response("cannot read the file\n", {
        status: code === "NOT_FOUND" ? 404 : code === "RELAY_MEDIA_SPENT" ? 429 : 502,
        headers: { "Cache-Control": "no-store" },
      })
    }
  }
}

function bodyOf(read: ReadPart, first: Part, from: number, end: number): BodyInit {
  let at = from
  let part: Part | null = first
  const body = new ReadableStream<Uint8Array>(
    {
      async pull(stream) {
        const { version, base64 } = part ?? (await read(at, Math.min(PART_BYTES, end - at)))
        part = null
        const bytes = Buffer.from(base64, "base64").subarray(0, end - at)
        if (version !== first.version || bytes.length === 0) throw new Error("the file changed while it was read")
        at += bytes.length
        stream.enqueue(bytes)
        if (at >= end) stream.close()
      },
    },
    { highWaterMark: 0 },
  )
  return body as BodyInit
}

async function answer(req: Request, read: ReadPart): Promise<Response> {
  const head = req.method === "HEAD"
  const asked = rangeOf(req.headers.get("range"))
  const from = asked === null ? 0 : "from" in asked ? asked.from : Math.max(0, (await read(0, 1)).size - asked.last)
  const want = asked && "to" in asked && asked.to !== Number.MAX_SAFE_INTEGER ? asked.to - from + 1 : PART_BYTES
  const first = await read(from, head ? 1 : Math.min(want, PART_BYTES))
  const { mime, size, version } = first
  const etag = `"${version}"`
  const headers = { ...HEADERS, "Content-Type": mime, "Accept-Ranges": "bytes", ETag: etag }
  if (asked && (req.headers.get("if-range") ?? etag) === etag) {
    if (from >= size)
      return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } })
    const end = Math.min(size, from + want)
    return new Response(head ? null : bodyOf(read, first, from, end), {
      status: 206,
      headers: {
        ...headers,
        "Content-Length": String(end - from),
        "Content-Range": `bytes ${from}-${end - 1}/${size}`,
      },
    })
  }
  if (head || size === 0) return new Response(null, { headers: { ...headers, "Content-Length": String(size) } })
  return new Response(bodyOf(read, from === 0 ? first : await read(0, PART_BYTES), 0, size), { headers })
}
