const frame = document.getElementById("page")
const text = new TextEncoder()
const bytes = (b64) => Uint8Array.from(atob(b64.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0))
const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("")
const LOOPBACK = /^(localhost|127(\.\d{1,3}){3}|\[::1\]|.+\.localhost)$/

let rove = null
let devPort = 0
let roveOrigin = ""

async function proves({ key, port, parent: named, signature }, origin) {
  if (![key, named, signature].every((v) => typeof v === "string") || !Number.isInteger(port) || named !== origin) return false
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", text.encode(`rove-preview\n${key}\n${port}`)))
  const label = [...digest.subarray(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("")
  if (location.hostname.split(".")[0] !== label) return false
  const algorithm = { name: "ECDSA", namedCurve: "P-256" }
  const known = await crypto.subtle.importKey("raw", bytes(key), algorithm, false, ["verify"])
  const said = text.encode(`rove-preview\n${nonce}\n${port}\n${named}`)
  return crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, known, bytes(signature), said)
}

const jar = { text: "", at: 0, writes: 0 }
let writing = Promise.resolve()

function keep(headers, writes) {
  const { "x-rove-cookies": said, ...rest } = headers
  if (typeof said !== "string") return rest
  const [revision, cookies = ""] = said.split(" ")
  const at = Number.parseInt(revision, 36)
  if (writes === jar.writes && at >= jar.at) {
    jar.text = decodeURIComponent(cookies)
    jar.at = at
  }
  return rest
}

function ask(request, reply, over = () => {}) {
  const { writes } = jar
  const { port1, port2 } = new MessageChannel()
  port1.onmessage = ({ data }) => {
    const said = data?.type === "head" ? { ...data, headers: keep(data.headers ?? {}, writes) } : data
    reply?.postMessage(said, data?.bytes instanceof ArrayBuffer ? [data.bytes] : [])
    if (data?.type === "end" || data?.type === "error") {
      port1.close()
      reply?.close()
      over()
    }
  }
  if (reply) reply.onmessage = ({ data }) => port1.postMessage(data)
  rove.postMessage({ type: "fetch", ...request }, [port2, ...(request.body ? [request.body] : [])])
}

globalThis.roveJar = {
  read: () => jar.text,
  write(cookie, path) {
    const [pair = "", ...attributes] = cookie.split(";")
    const name = pair.split("=")[0].trim()
    const gone = attributes.some((a) => {
      const [what, value = ""] = a.trim().split("=")
      return /^max-age$/i.test(what) ? Number(value) <= 0 : /^expires$/i.test(what) && Date.parse(value) <= Date.now()
    })
    const others = jar.text.split("; ").filter((p) => p && p.split("=")[0] !== name)
    jar.text = [...others, ...(gone || !name ? [] : [pair.trim()])].join("; ")
    jar.writes++
    const request = { path: `/__rove/cookie?path=${encodeURIComponent(path)}`, method: "POST", headers: {}, body: text.encode(cookie).buffer }
    writing = writing.then(() => new Promise((over) => ask(request, null, over)))
  },
}

function pathOf(url) {
  const to = new URL(url)
  if (to.origin === location.origin) return `${to.pathname}${to.search}`
  const mine = to.protocol === "http:" && LOOPBACK.test(to.hostname) && Number(to.port || 80) === devPort
  return mine ? `${to.pathname}${to.search}` : null
}

navigator.serviceWorker?.addEventListener("message", async ({ data, ports: [reply] }) => {
  if (data?.type !== "fetch" || !reply) return
  const path = rove ? pathOf(data.url) : null
  if (path === null) return reply.postMessage({ type: rove ? "elsewhere" : "closed" })
  await writing
  ask({ path, method: data.method, headers: data.headers, body: data.body }, reply)
})
navigator.serviceWorker?.startMessages()

async function start() {
  const worker = await navigator.serviceWorker.register("/__rove/sw.js", { scope: "/", updateViaCache: "none" })
  const next = worker.active ?? worker.waiting ?? worker.installing
  if (next.state !== "activated")
    await new Promise((ready) => next.addEventListener("statechange", () => next.state === "activated" && ready()))
  const to = location.hash.slice(1)
  frame.src = /^\/(?!\/|__rove\/)/.test(to) ? to : "/"
  frame.hidden = false
}

addEventListener("message", async (event) => {
  const { data, source, origin, ports } = event
  if (source === frame.contentWindow && origin === location.origin) {
    if (data?.type === "rove.preview.page" && rove && ports[0]) parent.postMessage(data, roveOrigin, [ports[0]])
    if (data?.type === "rove.proxyWsOpen" && rove && ports[0])
      rove.postMessage({ type: "socket", path: data.path, protocols: data.protocols }, [ports[0]])
    return
  }
  if (source !== parent || data?.type !== "rove.preview.accept" || rove || !ports[0]) return
  if (!(await proves(data, origin).catch(() => false))) return parent.postMessage({ type: "rove.preview.unproven" }, origin)
  if (rove) return
  rove = ports[0]
  devPort = data.port
  roveOrigin = origin
  await start().catch(() => parent.postMessage({ type: "rove.preview.noworker" }, roveOrigin))
})

if (parent === window) document.getElementById("alone").hidden = false
else parent.postMessage({ type: "rove.preview.outer", nonce }, "*")
