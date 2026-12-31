import { heldFile } from "../held-file.ts"

const IN_MEMORY_BYTES = 8 * 1024 * 1024
const SHARED_CACHE = /^(?:public|private|proxy-revalidate|s-maxage\s*=.*)$/i

export const STRIPPED_RES_HEADERS = new Set([
  "connection",
  "keep-alive",
  "transfer-encoding",
  "set-cookie",
  "x-frame-options",
  "content-security-policy",
  "content-security-policy-report-only",
  "referrer-policy",
  "clear-site-data",
  "cdn-cache-control",
  "cloudflare-cdn-cache-control",
  "surrogate-control",
])

export const isUnpacked = ({ headers }: Response): boolean =>
  /^(?:x-gzip|gzip|deflate|br|zstd)$/i.test(headers.get("content-encoding")?.trim() ?? "")

export function forThisBrowserOnly(cacheControl: string | null): string {
  const kept = (cacheControl ?? "").split(",").map((part) => part.trim())
  return ["private", ...kept.filter((part) => part && !SHARED_CACHE.test(part))].join(", ")
}

function playedLength(req: Request, upstream: Response): number | null {
  const throughCloudflare = req.headers.has("cf-connecting-ip")
  const played =
    /^(?:audio|video)\//i.test(upstream.headers.get("content-type") ?? "") ||
    /^(?:audio|video)$/.test(req.headers.get("sec-fetch-dest") ?? "")
  const size = Number(upstream.headers.get("content-length"))
  const known = played && !upstream.headers.has("content-encoding") && Number.isSafeInteger(size) && size > 0
  const cutByCloudflare = throughCloudflare && upstream.status === 200 && !req.headers.has("range")
  return known && (size <= IN_MEMORY_BYTES || cutByCloudflare) ? size : null
}

async function* piecesOf(body: ReadableStream<Uint8Array>, signal: AbortSignal): AsyncGenerator<Uint8Array> {
  const reader = body.getReader()
  const stop = () => void reader.cancel().catch(() => {})
  signal.addEventListener("abort", stop, { once: true })
  try {
    for (let part = await reader.read(); !part.done; part = await reader.read()) yield part.value
    signal.throwIfAborted()
  } finally {
    signal.removeEventListener("abort", stop)
    stop()
  }
}

export async function passOn(req: Request, upstream: Response, headers: Headers): Promise<Response> {
  const { status, body } = upstream
  const size = playedLength(req, upstream)
  if (size === null || !body) return new Response(body, { status, headers })
  try {
    const sized =
      size <= IN_MEMORY_BYTES
        ? await upstream.arrayBuffer()
        : await heldFile(piecesOf(body, req.signal), size, req.signal)
    return new Response(sized, { status, headers })
  } catch {
    if (!upstream.bodyUsed) return new Response(body, { status, headers })
    return new Response("the file ended early\n", { status: 502, headers: { "Cache-Control": "no-store" } })
  }
}
