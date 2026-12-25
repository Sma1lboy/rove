self.importScripts?.("preview-frame.js", "sw-media.js")

const GLYPH = { done: "✓", needs_input: "?", error: "✕" }
const PROXY_PREFIX = "/__port/"
const isPage = (client) => !/^https?:\/\/[^/]+\/(relay-media|__port)\//.test(client.url)
const STATE_CACHE = "rove-port-proxy-v1"
const STATE_URL = "https://rove-sw.internal/state"
const NO_BODY = new Set([101, 204, 205, 304])
const MAX_REDIRECTS = 5

let proxyMode = "direct"
let modeKnown = false
let hostClientId = null
let hydrated = false
let hydrating = null
const clientGrants = new Map()
const grantPorts = new Map()

self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()))

function isLoopbackHost(hostname) {
  return (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "[::1]" ||
    /^127(\.\d{1,3}){3}$/.test(hostname)
  )
}

function portOf(url) {
  return Number(url.port || (url.protocol === "https:" ? 443 : 80))
}

function parsePortPath(pathname) {
  if (!pathname.startsWith(PROXY_PREFIX)) return null
  const after = pathname.slice(PROXY_PREFIX.length)
  const slash = after.indexOf("/")
  const grant = slash === -1 ? after : after.slice(0, slash)
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(grant)) return null
  const rest = slash === -1 ? "/" : after.slice(slash) || "/"
  return { grant, rest }
}

const CLIENT_PRUNE_GRACE_MS = 30_000

async function persistState() {
  await hydrate()
  try {
    const liveClients = await self.clients.matchAll({ type: "window", includeUncontrolled: true })
    const liveIds = new Set(liveClients.map((c) => c.id))
    const now = Date.now()
    const clients = {}
    for (const [id, entry] of clientGrants) {
      const fresh = typeof entry.boundAt === "number" && now - entry.boundAt < CLIENT_PRUNE_GRACE_MS
      if (liveIds.size === 0 || liveIds.has(id) || fresh) clients[id] = entry
      else clientGrants.delete(id)
    }
    const grants = Object.fromEntries(grantPorts)
    const cache = await caches.open(STATE_CACHE)
    await cache.put(
      STATE_URL,
      new Response(JSON.stringify({ mode: proxyMode, hostClientId, clients, grants }), {
        headers: { "Content-Type": "application/json" },
      }),
    )
  } catch {}
}

function hydrate() {
  if (hydrated) return Promise.resolve()
  if (hydrating) return hydrating
  hydrating = (async () => {
    try {
      const cache = await caches.open(STATE_CACHE)
      const res = await cache.match(STATE_URL)
      if (res) {
        const data = await res.json()
        if (data && typeof data === "object") {
          if (!modeKnown && (data.mode === "relay" || data.mode === "direct")) proxyMode = data.mode
          if (typeof data.hostClientId === "string" && !hostClientId) hostClientId = data.hostClientId
          if (data.grants && typeof data.grants === "object") {
            for (const [g, p] of Object.entries(data.grants)) {
              if (typeof p === "number" && !grantPorts.has(g)) grantPorts.set(g, p)
            }
          }
          if (data.clients && typeof data.clients === "object") {
            for (const [id, entry] of Object.entries(data.clients)) {
              if (entry && typeof entry.grant === "string" && !clientGrants.has(id)) {
                clientGrants.set(id, {
                  grant: entry.grant,
                  port: typeof entry.port === "number" ? entry.port : 0,
                  boundAt: typeof entry.boundAt === "number" ? entry.boundAt : 0,
                })
              }
            }
          }
        }
      }
    } catch {}
    hydrated = true
    modeKnown = true
    hydrating = null
  })()
  return hydrating
}

function bindClient(clientId, grant, port) {
  if (!clientId || clientId === hostClientId) return
  const resolvedPort = port || grantPorts.get(grant) || 0
  const prev = clientGrants.get(clientId)
  if (prev && prev.grant === grant && prev.port === resolvedPort) return
  clientGrants.set(clientId, { grant, port: resolvedPort, boundAt: Date.now() })
  void persistState()
}

function matchesProxiedOrigin(url, entry) {
  if (url.origin === self.location.origin) return true
  return url.protocol === "http:" && isLoopbackHost(url.hostname) && entry.port > 0 && portOf(url) === entry.port
}

async function pingClient(client) {
  return new Promise((resolve) => {
    const ch = new MessageChannel()
    const timer = setTimeout(() => {
      ch.port1.close()
      resolve(null)
    }, 1500)
    ch.port1.onmessage = (ev) => {
      clearTimeout(timer)
      ch.port1.close()
      const data = ev.data
      if (data && data.type === "rove.proxyHost") resolve({ client, mode: data.mode })
      else resolve(null)
    }
    try {
      client.postMessage({ type: "rove.proxyPing" }, [ch.port2])
    } catch {
      clearTimeout(timer)
      ch.port1.close()
      resolve(null)
    }
  })
}

async function findHostClient() {
  if (hostClientId) {
    const known = await self.clients.get(hostClientId)
    if (known) return known
    hostClientId = null
  }
  const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true })
  for (const client of all) {
    if (clientGrants.has(client.id) || !isPage(client)) continue
    const hit = await pingClient(client)
    if (hit) {
      hostClientId = hit.client.id
      if (hit.mode === "relay" || hit.mode === "direct") proxyMode = hit.mode
      void persistState()
      return hit.client
    }
  }
  return null
}

async function relayFetchOnce(host, path, method, headers, bodyBuf) {
  return new Promise((resolve, reject) => {
    const ch = new MessageChannel()
    let settled = false
    let streamController = null
    const buffered = []
    let ended = false
    let streamError = null

    ch.port1.onmessage = (ev) => {
      const msg = ev.data || {}
      if (msg.type === "head") {
        if (settled) return
        settled = true
        const rawStatus = typeof msg.status === "number" ? msg.status : 502
        const status = rawStatus >= 200 && rawStatus <= 599 ? rawStatus : 502
        const resHeaders = new Headers()
        if (msg.headers && typeof msg.headers === "object") {
          for (const [k, v] of Object.entries(msg.headers)) {
            if (typeof v === "string") {
              try {
                resHeaders.append(k, v)
              } catch {}
            }
          }
        }
        if (NO_BODY.has(status)) {
          ch.port1.close()
          resolve(new Response(null, { status, headers: resHeaders }))
          return
        }
        const stream = new ReadableStream({
          start(controller) {
            streamController = controller
            for (const c of buffered.splice(0)) controller.enqueue(c)
            if (streamError) {
              controller.error(streamError)
              streamController = null
            } else if (ended) {
              controller.close()
              streamController = null
            }
          },
          cancel() {
            streamController = null
            try {
              ch.port1.postMessage({ type: "abort" })
            } catch {}
            ch.port1.close()
          },
        })
        resolve(new Response(stream, { status, headers: resHeaders }))
        return
      }
      if (msg.type === "chunk") {
        const bytes = msg.bytes instanceof ArrayBuffer ? new Uint8Array(msg.bytes) : new Uint8Array(msg.bytes || [])
        if (streamController) streamController.enqueue(bytes)
        else buffered.push(bytes)
        return
      }
      if (msg.type === "end") {
        ended = true
        ch.port1.close()
        if (streamController) {
          streamController.close()
          streamController = null
        }
        return
      }
      if (msg.type === "error") {
        const err = new Error(typeof msg.message === "string" ? msg.message : "relay proxy error")
        ch.port1.close()
        if (!settled) {
          settled = true
          reject(err)
        } else if (streamController) {
          streamController.error(err)
          streamController = null
        } else {
          streamError = err
        }
      }
    }

    const transfer = [ch.port2]
    if (bodyBuf) transfer.push(bodyBuf)
    try {
      host.postMessage({ type: "rove.proxyFetch", path, method, headers, body: bodyBuf }, transfer)
    } catch (err) {
      ch.port1.close()
      reject(err)
    }
  })
}

self.relayFetchOnce = relayFetchOnce

async function proxyViaRelay(request, proxyPath) {
  const host = await findHostClient()
  if (!host) {
    return new Response("Rove relay host window is not active\n", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    })
  }
  const method = request.method.toUpperCase()
  const headers = {}
  request.headers.forEach((v, k) => {
    const lower = k.toLowerCase()
    if (lower !== "host" && lower !== "connection" && lower !== "origin") headers[lower] = v
  })
  const hasBody = method !== "GET" && method !== "HEAD"
  const rawBody = hasBody ? await request.arrayBuffer() : null
  let currentPath = proxyPath
  let currentMethod = method
  let currentBody = rawBody
  const follow = request.mode !== "navigate" && request.redirect === "follow"

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const sendBody = currentBody ? currentBody.slice(0) : null
    const res = await relayFetchOnce(host, currentPath, currentMethod, headers, sendBody)
    if (!follow || ![301, 302, 303, 307, 308].includes(res.status)) return res
    const loc = res.headers.get("location")
    if (!loc) return res
    const nextUrl = new URL(loc, self.location.origin)
    if (nextUrl.origin !== self.location.origin || !nextUrl.pathname.startsWith(PROXY_PREFIX)) return res
    currentPath = `${nextUrl.pathname}${nextUrl.search}`
    if (res.status === 303 || ((res.status === 301 || res.status === 302) && currentMethod === "POST")) {
      currentMethod = "GET"
      currentBody = null
      Reflect.deleteProperty(headers, "content-type")
      Reflect.deleteProperty(headers, "content-length")
    }
  }
  return new Response("too many redirects\n", { status: 508 })
}

async function proxyViaDirect(request, proxyPath) {
  const targetUrl = `${self.location.origin}${proxyPath}`
  const method = request.method.toUpperCase()
  const headers = new Headers(request.headers)
  const init = {
    method,
    headers,
    credentials: "same-origin",
    redirect: request.mode === "navigate" ? "manual" : request.redirect,
  }
  if (method !== "GET" && method !== "HEAD") {
    init.body = await request.arrayBuffer()
  }
  return fetch(new Request(targetUrl, init))
}

async function dispatchProxy(request, proxyPath) {
  await hydrate()
  if (proxyMode === "relay") return proxyViaRelay(request, proxyPath)
  return proxyViaDirect(request, proxyPath)
}

function bindPortRequest(event, url) {
  const parsed = parsePortPath(url.pathname)
  if (!parsed) return null
  const port = grantPorts.get(parsed.grant) || 0
  if (event.resultingClientId) bindClient(event.resultingClientId, parsed.grant, port)
  if (event.clientId && event.request.mode !== "navigate") bindClient(event.clientId, parsed.grant, port)
  return parsed
}

async function handlePortRequest(event, url) {
  await hydrate()
  const parsed = bindPortRequest(event, url)
  if (!parsed || proxyMode === "direct") return fetch(event.request)
  return dispatchProxy(event.request, `${PROXY_PREFIX}${parsed.grant}${parsed.rest}${url.search}`)
}

async function resolveClientEntry(clientId) {
  const cached = clientGrants.get(clientId)
  if (cached) return cached
  const client = await self.clients.get(clientId)
  if (!client || client.id === hostClientId) return null
  try {
    const clientUrl = new URL(client.url)
    const parsed = parsePortPath(clientUrl.pathname)
    if (parsed) {
      const entry = { grant: parsed.grant, port: grantPorts.get(parsed.grant) || 0 }
      clientGrants.set(clientId, entry)
      void persistState()
      return entry
    }
  } catch {}
  return null
}

async function handleMappedClientRequest(event, url, entry) {
  if (event.request.mode === "navigate" && event.resultingClientId) {
    bindClient(event.resultingClientId, entry.grant, entry.port)
  }
  const existing = parsePortPath(url.pathname)
  const proxyPath =
    existing && existing.grant === entry.grant
      ? `${PROXY_PREFIX}${existing.grant}${existing.rest}${url.search}`
      : `${PROXY_PREFIX}${entry.grant}${url.pathname}${url.search}`
  return dispatchProxy(event.request, proxyPath)
}

async function coldStartFetch(event, url) {
  await hydrate()
  const entry = await resolveClientEntry(event.clientId)
  if (!entry || !matchesProxiedOrigin(url, entry)) return fetch(event.request)
  return handleMappedClientRequest(event, url, entry)
}

self.addEventListener("message", (event) => {
  const data = event.data
  if (!data || typeof data !== "object") return
  if (data.type === "rove.proxyHost") {
    if (data.mode === "relay" || data.mode === "direct") {
      proxyMode = data.mode
      modeKnown = true
    }
    if (event.source && typeof event.source.id === "string") hostClientId = event.source.id
    void persistState()
    event.ports?.[0]?.postMessage({ ok: true, mode: proxyMode })
    return
  }
  if (data.type === "rove.mediaPing") {
    event.ports?.[0]?.postMessage({ media: event.source.id })
    return
  }
  if (data.type === "rove.proxyRegisterGrant") {
    if (typeof data.grant === "string" && typeof data.port === "number") {
      grantPorts.set(data.grant, data.port)
      void persistState()
    }
    event.ports?.[0]?.postMessage({ ok: true })
  }
})

self.addEventListener("fetch", (event) => {
  let url
  try {
    url = new URL(event.request.url)
  } catch {
    return
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return
  if (url.origin === self.location.origin) {
    if (url.pathname === "/sw.js" || url.pathname.startsWith("/c/") || url.pathname.includes("/__alma_e2e__")) return
    if (url.pathname.startsWith("/relay-media/")) {
      event.respondWith(self.serveMedia(event.request, url.pathname.slice("/relay-media/".length)))
      return
    }
    if (url.pathname.startsWith(PROXY_PREFIX)) {
      if (!modeKnown || proxyMode === "relay") event.respondWith(handlePortRequest(event, url))
      else bindPortRequest(event, url)
      return
    }
  }
  const clientId = event.clientId
  if (!clientId) return
  if (hydrated) {
    const entry = clientGrants.get(clientId)
    if (!entry || !matchesProxiedOrigin(url, entry)) return
    event.respondWith(handleMappedClientRequest(event, url, entry))
    return
  }
  if (url.origin === self.location.origin || isLoopbackHost(url.hostname)) {
    event.respondWith(coldStartFetch(event, url))
  }
})

self.addEventListener("push", (event) => {
  let message = {}
  try {
    message = event.data ? event.data.json() : {}
  } catch {}
  const taskId = typeof message.taskId === "string" ? message.taskId : ""
  const kind = typeof message.kind === "string" ? message.kind : "done"
  const title = typeof message.title === "string" && message.title ? message.title : "Rove"
  const body = typeof message.body === "string" ? message.body : (GLYPH[kind] ?? "")
  const tag = typeof message.tag === "string" ? message.tag : `task:${taskId}:${kind}`
  event.waitUntil(
    self.registration.showNotification(`Rove — ${title}`, {
      body,
      tag,
      icon: "icon-192.png",
      data: { taskId },
    }),
  )
})

async function openTask(taskId) {
  const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true })
  const page = pages.find(isPage)
  if (page) {
    await page.focus().catch(() => undefined)
    page.postMessage({ type: "rove.openTask", taskId })
    return
  }
  const url = new URL(self.registration.scope)
  if (taskId) url.searchParams.set("task", taskId)
  await self.clients.openWindow(url.href)
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  event.waitUntil(openTask(event.notification.data?.taskId ?? ""))
})
