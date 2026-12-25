const NO_BODY = new Set([101, 204, 205, 304])
const REDIRECT = new Set([301, 302, 303, 307, 308])
const MAX_REDIRECTS = 5
const LOOPBACK = /^(localhost|127(\.\d{1,3}){3}|\[::1\]|.+\.localhost)$/

self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()))

const plain = (text, status) => new Response(`${text}\n`, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } })

const ASK_AGAIN = `<!doctype html><script>(async () => {
  let own = false
  try {
    for (let w = window; w !== w.parent && !own; w = w.parent) own = Boolean(w.parent.roveJar)
  } catch {}
  if (!own) return
  const { port1, port2 } = new MessageChannel()
  port1.onmessage = () => location.reload()
  const { active } = await navigator.serviceWorker.ready
  active.postMessage({ type: "own", url: location.href.split("#")[0] }, [port2])
})()</script>`

const admitted = new Set()

self.addEventListener("message", ({ data, ports: [reply] }) => {
  if (data?.type !== "own" || typeof data.url !== "string" || !reply) return
  admitted.add(data.url)
  reply.postMessage("ready")
})

const startedHere = (request) =>
  request.mode !== "navigate" || request.referrer.startsWith(`${location.origin}/`) || admitted.delete(request.url.split("#")[0])

function askAgain(request) {
  if (request.method !== "GET") return plain("forbidden", 403)
  return new Response(ASK_AGAIN, { status: 401, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } })
}

function through(client, message) {
  const { port1, port2 } = new MessageChannel()
  const copy = message.body?.slice(0)
  return new Promise((resolve, reject) => {
    let stream = null
    port1.onmessage = ({ data }) => {
      if (data.type === "closed" || data.type === "elsewhere") {
        port1.close()
        resolve(data.type)
      } else if (data.type === "head") {
        const status = data.status >= 200 && data.status <= 599 ? data.status : 502
        const headers = new Headers()
        for (const [name, value] of Object.entries(data.headers))
          try {
            headers.append(name, value)
          } catch {}
        const content = new ReadableStream({
          start: (controller) => {
            stream = controller
          },
          cancel: () => {
            stream = null
            port1.postMessage({ type: "abort" })
          },
        })
        resolve(new Response(NO_BODY.has(status) ? null : content, { status, headers }))
      } else if (data.type === "chunk") stream?.enqueue(new Uint8Array(data.bytes))
      else {
        port1.close()
        if (data.type === "error") {
          reject(new Error(data.message))
          stream?.error(new Error(data.message))
        } else stream?.close()
      }
    }
    client.postMessage({ type: "fetch", ...message, body: copy }, [port2, ...(copy ? [copy] : [])])
  })
}

async function answer(request) {
  const headers = {}
  request.headers.forEach((value, name) => {
    headers[name] = value
  })
  if (request.referrer.startsWith("http")) headers.referer = request.referrer
  if (request.mode === "navigate") headers.accept ??= "text/html"
  const bare = request.method === "GET" || request.method === "HEAD"
  const first = { url: request.url, method: request.method, headers, body: bare ? null : await request.clone().arrayBuffer() }
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true })
  const outers = windows.filter((w) => w.url.startsWith(`${location.origin}/__rove/`))
  for (const client of outers.sort((a, b) => (b.visibilityState === "visible") - (a.visibilityState === "visible"))) {
    let next = first
    for (let hops = 0; hops <= MAX_REDIRECTS; hops++) {
      const said = await through(client, next).catch(() => plain("Rove did not answer", 502))
      if (said === "elsewhere") return fetch(hops === 0 ? request : next.url)
      if (said === "closed") break
      const to = REDIRECT.has(said.status) ? said.headers.get("location") : null
      if (to === null || request.mode === "navigate" || request.redirect !== "follow") return said
      const { "content-type": _, ...bodiless } = headers
      const again = said.status === 307 || said.status === 308 || bare
      next = { ...(again ? next : { method: "GET", headers: bodiless, body: null }), url: new URL(to, next.url).href }
    }
  }
  return plain("Open this preview from the Browser panel in Rove.", 503)
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url)
  const own = url.origin === self.location.origin
  if (own ? url.pathname.startsWith("/__rove/") : url.protocol !== "http:" || !LOOPBACK.test(url.hostname)) return
  event.respondWith(startedHere(event.request) ? answer(event.request) : askAgain(event.request))
})
