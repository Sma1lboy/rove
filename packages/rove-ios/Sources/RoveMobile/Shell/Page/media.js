;(() => {
  const policy = document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content ?? ""
  if (!document.getElementById("relay-splash") || !policy.includes("rove-media:")) return
  const PLAYER = "<!doctype html><style>video,audio{position:fixed;inset:0;width:100%;height:100%}</style>"
  const BLOCK = 256 * 1024
  const KEPT = 24
  const { setAttribute } = Element.prototype
  HTMLIFrameElement.prototype.setAttribute = function (name, value) {
    const player = name === "src" && value === "/relay-media/frame"
    setAttribute.call(this, player ? "srcdoc" : name, player ? PLAYER : value)
  }
  document.addEventListener(
    "load",
    ({ target }) => {
      if (!(target instanceof HTMLIFrameElement) || target.getAttribute("srcdoc") !== PLAYER) return
      target.contentWindow.HTMLMediaElement.prototype.setAttribute = function (name, value) {
        setAttribute.call(this, name, name === "src" ? value.replace(/^\/relay-media\//, "rove-media://") : value)
      }
    },
    true,
  )

  const say = (message) => webkit.messageHandlers.media.postMessage(message)
  const pack = (bytes) => {
    let text = ""
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(text)
  }
  const blocks = new Map()
  const read = async (url, index) => {
    const bytes = new Uint8Array(BLOCK)
    let head = {}
    let ok = false
    let length = 0
    await globalThis.__roveRelay.fetchStream(`/media/${/^rove-media:\/\/app\/([\w-]{32})/.exec(url)?.[1]}`, {
      method: "GET",
      headers: { range: `bytes=${index * BLOCK}-${(index + 1) * BLOCK - 1}` },
      onHeaders(status, raw) {
        head = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k.toLowerCase(), String(v)]))
        ok = status === 206 && /^(video|audio)\//.test(head["content-type"] ?? "")
      },
      onChunk(chunk) {
        if (!ok) return
        bytes.set(chunk, length)
        length += chunk.length
      },
    })
    const size = Number(/^bytes \d+-\d+\/(\d+)$/.exec(head["content-range"] ?? "")?.[1])
    if (!ok || !(size > 0) || length === 0) throw new Error("the recording could not be read")
    return { bytes: bytes.subarray(0, length), size, type: head["content-type"], etag: head.etag }
  }
  const block = (url, index) => {
    const key = `${index} ${url}`
    const found = blocks.get(key) ?? read(url, index)
    blocks.delete(key)
    blocks.set(key, found)
    found.catch(() => blocks.delete(key))
    if (blocks.size > KEPT) blocks.delete(blocks.keys().next().value)
    return found
  }

  const jobs = new Set()
  window.__roveMedia = {
    async open(job, url, from, to) {
      jobs.add(job)
      try {
        const first = await block(url, Math.floor(from / BLOCK))
        const last = Math.min(to, first.size - 1)
        if (!jobs.has(job)) return
        const headers = {
          "Accept-Ranges": "bytes",
          "Content-Length": String(last - from + 1),
          "Content-Range": `bytes ${from}-${last}/${first.size}`,
          "Content-Type": first.type,
        }
        say({ job, status: 206, headers })
        for (let at = from; at <= last; ) {
          const index = Math.floor(at / BLOCK)
          const { bytes, etag } = await block(url, index)
          if (!jobs.has(job)) return
          const part = bytes.subarray(at - index * BLOCK, last + 1 - index * BLOCK)
          if (etag !== first.etag || part.length === 0) throw new Error("the recording changed while it was read")
          say({ job, chunk: pack(part) })
          at += part.length
        }
        say({ job, done: true })
      } catch (err) {
        if (jobs.has(job)) say({ job, error: err instanceof Error ? err.message : String(err) })
      } finally {
        jobs.delete(job)
      }
    },
    abort(job) {
      jobs.delete(job)
    },
  }
})()
