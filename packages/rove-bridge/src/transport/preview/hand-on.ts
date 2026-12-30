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

export function forThisBrowserOnly(cacheControl: string | null): string {
  const kept = (cacheControl ?? "").split(",").map((part) => part.trim())
  return ["private", ...kept.filter((part) => part && !SHARED_CACHE.test(part))].join(", ")
}

function lengthMatters(req: Request, upstream: Response): number | null {
  const throughCloudflare = req.headers.has("cf-connecting-ip")
  const played =
    /^(?:audio|video)\//i.test(upstream.headers.get("content-type") ?? "") ||
    /^(?:audio|video)$/.test(req.headers.get("sec-fetch-dest") ?? "")
  const size = Number(upstream.headers.get("content-length"))
  const whole = upstream.status === 200 && !req.headers.has("range") && !upstream.headers.has("content-encoding")
  return throughCloudflare && played && whole && Number.isSafeInteger(size) && size > 0 ? size : null
}

async function* piecesOf(body: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  yield* body as unknown as AsyncIterable<Uint8Array>
}

export async function passOn(req: Request, upstream: Response, headers: Headers): Promise<Response> {
  const { status, body } = upstream
  const size = lengthMatters(req, upstream)
  if (size === null || !body) return new Response(body, { status, headers })
  try {
    const sized =
      size <= IN_MEMORY_BYTES ? await upstream.arrayBuffer() : await heldFile(piecesOf(body), size, req.signal)
    return new Response(sized, { status, headers })
  } catch {
    if (!upstream.bodyUsed) return new Response(body, { status, headers })
    return new Response("the file ended early\n", { status: 502, headers: { "Cache-Control": "no-store" } })
  }
}
