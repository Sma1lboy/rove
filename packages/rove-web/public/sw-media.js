const MEDIA_PREFIX = "/relay-media/"
const MEDIA_FIRST = 128 * 1024
const MEDIA_PART = 1024 * 1024
const MEDIA_SETTLE_MS = 200
const MEDIA_FRAME = "<!doctype html><style>video,audio{position:fixed;inset:0;width:100%;height:100%}</style>"
const MEDIA_POLICY = `default-src 'none'; media-src ${self.location.origin}${MEDIA_PREFIX}; style-src 'unsafe-inline'; frame-ancestors 'self'`
const mediaFiles = new Map()

const mediaRefused = (status, more) => {
  const headers = { "Content-Security-Policy": MEDIA_POLICY, "X-Content-Type-Options": "nosniff", ...more }
  return new Response(null, { status, headers })
}

async function mediaPart(page, grant, from, to) {
  const got = await self.relayFetchOnce(page, `/media/${grant}`, "GET", { range: `bytes=${from}-${to}` }, null)
  const size = /^bytes \d+-\d+\/(\d+)$/.exec(got.headers.get("content-range") ?? "")?.[1]
  const type = got.headers.get("content-type") ?? ""
  if (got.status === 206 && size && /^(video|audio)\//.test(type))
    return { reader: got.body.getReader(), size: Number(size), type, etag: got.headers.get("etag") }
  void got.body?.cancel()
  return { refused: got.status >= 400 ? got.status : 404 }
}

self.serveMedia = async (request, name) => {
  if (name === "frame") {
    const headers = { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": MEDIA_POLICY }
    return new Response(MEDIA_FRAME, { headers })
  }
  const [, id, grant] = /^([^/%]+)\/([\w-]{32})$/.exec(name) ?? []
  if (!grant) return mediaRefused(404)
  const page = await self.clients.get(id)
  if (!page) return mediaRefused(503)
  const asked = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get("range") ?? "")
  const from = asked ? Number(asked[1]) : 0
  const to = asked?.[2] ? Number(asked[2]) : Number.POSITIVE_INFINITY
  let part = null
  let file = mediaFiles.get(request.url)
  if (!file) {
    part = await mediaPart(page, grant, from, Math.min(to, from + MEDIA_FIRST - 1))
    if (part.refused) return mediaRefused(part.refused)
    file = { size: part.size, type: part.type, etag: part.etag, next: 0 }
    mediaFiles.set(request.url, file)
  }
  if (from >= file.size) return mediaRefused(416, { "Content-Range": `bytes */${file.size}` })
  const end = Math.min(file.size - 1, asked && !asked[2] ? from + MEDIA_PART - 1 : to)
  const onward = from > 0 && from === file.next
  let settle = part || onward ? 0 : MEDIA_SETTLE_MS
  let length = onward ? MEDIA_PART : part ? MEDIA_FIRST * 2 : MEDIA_FIRST
  let at = from
  let stopped = false
  const next = async () => {
    if (settle) await new Promise((done) => setTimeout(done, settle))
    settle = 0
    if (stopped) return null
    const got = await mediaPart(page, grant, at, Math.min(end, at + length - 1))
    if (stopped) return void got.reader?.cancel()
    if (got.refused || got.etag !== file.etag) {
      mediaFiles.delete(request.url)
      throw new Error("the file changed, or its link has ended")
    }
    length = Math.min(length * 2, MEDIA_PART)
    return got
  }
  const pull = async (stream) => {
    let value = (await part?.reader.read())?.value
    if (!value) {
      part = await next()
      if (!part) return
      value = (await part.reader.read()).value
      if (!value) throw new Error("the file is shorter than it was")
    }
    at += value.length
    file.next = at
    stream.enqueue(value)
    if (at > end) stream.close()
  }
  const cancel = () => {
    stopped = true
    return part?.reader.cancel()
  }
  const headers = {
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-store",
    "Content-Length": String(end - from + 1),
    "Content-Security-Policy": `sandbox; ${MEDIA_POLICY}`,
    "Content-Type": file.type,
    "X-Content-Type-Options": "nosniff",
    ...(file.etag ? { ETag: file.etag } : {}),
    ...(asked ? { "Content-Range": `bytes ${from}-${end}/${file.size}` } : {}),
  }
  const body = new ReadableStream({ pull, cancel }, { highWaterMark: 0 })
  return new Response(body, { status: asked ? 206 : 200, headers })
}
