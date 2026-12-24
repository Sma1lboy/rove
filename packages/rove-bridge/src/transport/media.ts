import { randomBytes } from "node:crypto"
import type { FileHandle } from "node:fs/promises"
import { heldFile, openedFile } from "./held-file.ts"
import type { MediaBudget } from "./media-budget.ts"
import { BridgeError } from "./protocol.ts"

const PATH = /^\/media\/([\w-]{32})(?:\/|$)/
const PART_BYTES = 1024 * 1024
const IN_MEMORY_BYTES = 8 * PART_BYTES
const TTL_MS = 12 * 60 * 60 * 1000
const MAX_GRANTS = 500

interface Part {
  readonly mime: string
  readonly size: number
  readonly version: string
  readonly base64: string
}
type ReadPart = (offset: number, length: number) => Promise<Part>
type OpenHere = () => Promise<FileHandle | null>

interface Grant {
  readonly key: string
  readonly credential: string
  readonly read: ReadPart
  readonly openHere: OpenHere
  expiresAt: number
}

export interface MediaFile {
  readonly url: string
  readonly mime: string
  readonly size: number
  readonly version: string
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

  async open(
    credential: string,
    taskId: string,
    path: string,
    read: ReadPart,
    openHere: OpenHere = async () => null,
  ): Promise<MediaFile> {
    const { mime, size, version } = await read(0, 1)
    if (!/^(?:video|audio)\//.test(mime)) throw new BridgeError("NOT_PREVIEWABLE", `${path} is not a video or a sound`)
    const key = JSON.stringify([credential, taskId, path])
    const expiresAt = this.now() + TTL_MS
    let id = [...this.grants].find(([, grant]) => grant.key === key)?.[0]
    if (id !== undefined) this.grants.delete(id)
    id ??= randomBytes(24).toString("base64url")
    this.grants.set(id, { key, credential, read, openHere, expiresAt })
    const oldest = this.grants.keys().next().value
    if (this.grants.size > MAX_GRANTS && oldest !== undefined) this.grants.delete(oldest)
    const name = encodeURIComponent(path.slice(path.lastIndexOf("/") + 1))
    return { url: `/media/${id}/${name}?v=${encodeURIComponent(version)}`, mime, size, version }
  }

  revokeCredential(credential: string): void {
    for (const [id, grant] of this.grants) if (grant.credential === credential) this.grants.delete(id)
  }

  private live(id: string, grant: Grant): boolean {
    return this.grants.get(id) === grant && grant.expiresAt >= this.now() && this.valid(grant.credential)
  }

  async serve(req: Request, waitForUs: () => void = () => {}, budget?: MediaBudget): Promise<Response | null> {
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
    waitForUs()
    try {
      return await answer(
        req,
        (offset, length) => {
          if (!this.live(id, grant)) throw new BridgeError("NOT_FOUND", "this link has ended")
          const read = () => grant.read(offset, length)
          return budget ? budget.spend(read) : read()
        },
        budget ? async () => null : grant.openHere,
      )
    } catch (err) {
      const code = err instanceof BridgeError ? err.code : ""
      return new Response("cannot read the file\n", {
        status: code === "NOT_FOUND" ? 404 : code === "RELAY_MEDIA_SPENT" ? 429 : 502,
        headers: { "Cache-Control": "no-store" },
      })
    }
  }
}

async function* partsOf(read: ReadPart, first: Part, from: number, end: number): AsyncGenerator<Uint8Array> {
  let part = first
  for (let at = from; at < end; ) {
    const bytes = Buffer.from(part.base64, "base64").subarray(0, end - at)
    if (part.version !== first.version || bytes.length === 0) throw new Error("the file changed while it was read")
    yield bytes
    at += bytes.length
    if (at < end) part = await read(at, Math.min(PART_BYTES, end - at))
  }
}

const inMemory = async (parts: AsyncIterable<Uint8Array>) => Buffer.concat(await Array.fromAsync(parts))

function streamed(parts: AsyncGenerator<Uint8Array>): BodyInit {
  const body = new ReadableStream<Uint8Array>(
    {
      async pull(stream) {
        const { done, value } = await parts.next()
        if (done) stream.close()
        else stream.enqueue(value)
      },
      cancel: () => void parts.return(undefined),
    },
    { highWaterMark: 0 },
  )
  return body as BodyInit
}

async function wholeOf(req: Request, read: ReadPart, first: Part, openHere: OpenHere): Promise<BodyInit> {
  const parts = partsOf(read, first, 0, first.size)
  if (first.size <= IN_MEMORY_BYTES) return inMemory(parts)
  const bunWouldCutIt = req.headers.has("range")
  const file = bunWouldCutIt ? null : await openHere()
  return file ? openedFile(file, first.version) : heldFile(parts, first.size, req.signal)
}

async function rangeBody(
  read: ReadPart,
  first: Part,
  from: number,
  end: number,
  openHere: OpenHere,
): Promise<BodyInit> {
  const parts = partsOf(read, first, from, end)
  if (end - from <= IN_MEMORY_BYTES) return inMemory(parts)
  const file = await openHere()
  return file ? (await openedFile(file, first.version)).slice(from, end) : streamed(parts)
}

async function answer(req: Request, read: ReadPart, openHere: OpenHere): Promise<Response> {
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
    return new Response(head ? null : await rangeBody(read, first, from, end, openHere), {
      status: 206,
      headers: {
        ...headers,
        "Content-Length": String(end - from),
        "Content-Range": `bytes ${from}-${end - 1}/${size}`,
      },
    })
  }
  if (head || size === 0) return new Response(null, { headers: { ...headers, "Content-Length": String(size) } })
  const start = from === 0 ? first : await read(0, PART_BYTES)
  return new Response(await wholeOf(req, read, start, openHere), { headers })
}
