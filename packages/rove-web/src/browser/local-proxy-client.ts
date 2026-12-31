import type { Site } from "@sma1lboy/rove-core/lib/pure/preview/lan-address.ts"
import type { BridgeClient } from "../bridge.ts"
import { MAX_RELAY_PROXY_BODY_BYTES } from "../relay/relay-adapters.ts"
import {
  type RelayProxySocket,
  type RelayTransport,
  relayTransportInstance,
  relayed,
} from "../relay/relay-transport.ts"
import { createStore } from "../store.ts"
import { type PortHome, askedOf, siteKey } from "./preview/port-home.ts"

export interface PathGrant {
  readonly grant: string
  readonly port: number
  readonly basePath: string
  readonly sealed?: boolean
  readonly roveAt?: number
  readonly outer?: string
}

export interface PreviewGrant {
  readonly port: number
  readonly origin: string
  readonly ticket: string
  readonly asked: number
}

export type LocalProxyGrant = PathGrant | PreviewGrant

const SW_READY_TIMEOUT_MS = 4000
const LOST = 1006

const grantsBySite = new Map<string, LocalProxyGrant>()
const askedBySite = new Map<string, { readonly site: Site; readonly home?: PortHome }>()
const activeGrants = new Set<string>()
const watchedClients = new WeakSet<BridgeClient>()

export const proxyTrafficBytes = createStore(0)
export const proxyGrantEpoch = createStore(0)

let listenersInstalled = false
let workerReady = false
let workerReadyPromise: Promise<boolean> | null = null

export function cachedProxyGrant(site: Site, home?: PortHome): LocalProxyGrant | undefined {
  return grantsBySite.get(siteKey(site, home))
}

export function readyProxyGrant(site: Site, home?: PortHome): LocalProxyGrant | undefined {
  const grant = grantsBySite.get(siteKey(site, home))
  return grant && ("origin" in grant || grant.sealed || grant.outer || workerReady) ? grant : undefined
}

export function resetProxyGrants(): void {
  grantsBySite.clear()
  askedBySite.clear()
  activeGrants.clear()
}

export function watchProxyReconnect(client: BridgeClient): void {
  if (watchedClients.has(client)) return
  watchedClients.add(client)
  let prevState = client.conn.get().state
  client.conn.subscribe(() => {
    const state = client.conn.get().state
    const wasOpen = prevState === "open"
    prevState = state
    if (!wasOpen && state === "open") {
      resetProxyGrants()
      proxyGrantEpoch.set(proxyGrantEpoch.get() + 1)
    }
  })
  client.onOpen(() => {
    for (const { site, home } of askedBySite.values()) void askProxyGrant(client, site, home).catch(() => {})
  })
}

export function clearProxyTestState(): void {
  resetProxyGrants()
  workerReady = false
  workerReadyPromise = null
  proxyTrafficBytes.set(0)
  proxyGrantEpoch.set(0)
}

export const OUTER_PAGE = "/__rove/#"

export const inIosApp = (): boolean => Boolean(Reflect.get(globalThis, "webkit")?.messageHandlers?.port)

export function canUseLocalProxy(isRelayed = relayed, ownAddresses = false): boolean {
  return !isRelayed || ((ownAddresses || inIosApp()) && "serviceWorker" in navigator)
}

function addTraffic(bytes: number): void {
  if (bytes > 0) proxyTrafficBytes.set(proxyTrafficBytes.get() + bytes)
}

function postToWorker(worker: ServiceWorker, message: Record<string, unknown>): Promise<unknown> {
  return new Promise((resolve) => {
    const ch = new MessageChannel()
    const timer = window.setTimeout(() => {
      ch.port1.close()
      resolve(false)
    }, SW_READY_TIMEOUT_MS)
    ch.port1.onmessage = (ev) => {
      window.clearTimeout(timer)
      ch.port1.close()
      resolve(ev.data)
    }
    try {
      worker.postMessage(message, [ch.port2])
    } catch {
      window.clearTimeout(timer)
      ch.port1.close()
      resolve(false)
    }
  })
}

export async function handleSwProxyFetch(
  data: { path?: unknown; method?: unknown; headers?: unknown; body?: unknown },
  port: MessagePort,
  transport: RelayTransport,
  portsOpen = canUseLocalProxy(true),
): Promise<void> {
  const path = typeof data.path === "string" ? data.path : ""
  const recording = /^\/media\/[\w-]{32}$/.test(path)
  if (!recording && !(portsOpen && path.startsWith("/__port/"))) {
    port.postMessage({ type: "error", message: "invalid proxy path" })
    port.close()
    return
  }
  const method = typeof data.method === "string" ? data.method : "GET"
  const headers =
    data.headers && typeof data.headers === "object" ? (data.headers as Record<string, string>) : undefined
  const body = data.body instanceof ArrayBuffer && data.body.byteLength > 0 ? new Uint8Array(data.body) : undefined
  if (body) addTraffic(body.byteLength)
  const abort = new AbortController()
  port.onmessage = (ev) => {
    if (ev.data && typeof ev.data === "object" && ev.data.type === "abort") abort.abort()
  }
  let headSent = false
  try {
    if (transport.fetchStream) {
      await transport.fetchStream(path, {
        method,
        headers,
        body,
        signal: abort.signal,
        onHeaders(status, resHeaders) {
          headSent = true
          port.postMessage({ type: "head", status, headers: resHeaders })
        },
        onChunk(chunk) {
          addTraffic(chunk.byteLength)
          const copy = chunk.slice().buffer
          port.postMessage({ type: "chunk", bytes: copy }, [copy])
        },
      })
      if (!headSent) port.postMessage({ type: "head", status: 204, headers: {} })
      port.postMessage({ type: "end" })
    } else {
      const res = await transport.fetch(path, { method, headers, body })
      const resHeaders = Object.fromEntries(res.headers.entries())
      port.postMessage({ type: "head", status: res.status, headers: resHeaders })
      const bytes = new Uint8Array(await res.arrayBuffer())
      addTraffic(bytes.byteLength)
      if (bytes.byteLength > 0) {
        const copy = bytes.slice().buffer
        port.postMessage({ type: "chunk", bytes: copy }, [copy])
      }
      port.postMessage({ type: "end" })
    }
  } catch (err) {
    if (!abort.signal.aborted) {
      port.postMessage({ type: "error", message: err instanceof Error ? err.message : String(err) })
    }
  } finally {
    port.close()
  }
}

export async function handleProxyWsOpen(
  data: { grant?: unknown; path?: unknown; protocols?: unknown },
  port: MessagePort,
  transport: RelayTransport,
): Promise<void> {
  const grant = typeof data.grant === "string" ? data.grant : ""
  const rawPath = typeof data.path === "string" ? data.path : "/"
  const protocols = Array.isArray(data.protocols)
    ? data.protocols.filter((p): p is string => typeof p === "string")
    : []
  if (!grant || !activeGrants.has(grant) || !transport.openProxySocket) {
    port.postMessage({ type: "error" })
    port.postMessage({ type: "close", code: 1008, reason: "unauthorized proxy socket" })
    port.close()
    return
  }
  const url = new URL(rawPath.startsWith("/") ? rawPath : `/${rawPath}`, "http://localhost")
  const mark = crypto.randomUUID()
  const asked = `_rove_wsp=${encodeURIComponent(protocols.join(","))}&_rove_wsm=${mark}`
  const proxyPath = `/__port/${grant}${url.pathname}${url.search || "?"}${url.search && "&"}${asked}`
  let sock: RelayProxySocket | null = null
  let closed = false
  const finish = (code = 1000, reason = "") => {
    if (closed) return
    closed = true
    try {
      if (code === LOST) port.postMessage({ type: "error" })
      port.postMessage({ type: "close", code, reason })
    } catch {}
    port.close()
    try {
      sock?.close()
    } catch {}
  }
  port.onmessage = (ev) => {
    const msg = ev.data as { type?: unknown; text?: unknown; bytes?: unknown; code?: unknown; reason?: unknown } | null
    if (!msg || typeof msg !== "object") return
    if (msg.type === "close") {
      finish(typeof msg.code === "number" ? msg.code : 1000, typeof msg.reason === "string" ? msg.reason : "")
      return
    }
    if (msg.type === "send" && sock) {
      if (typeof msg.text === "string") {
        const size = new TextEncoder().encode(msg.text).byteLength
        if (size > MAX_RELAY_PROXY_BODY_BYTES) return
        addTraffic(size)
        try {
          sock.send(msg.text)
        } catch {
          finish(1011, "send failed")
        }
      } else if (msg.bytes instanceof ArrayBuffer) {
        if (msg.bytes.byteLength > MAX_RELAY_PROXY_BODY_BYTES) return
        addTraffic(msg.bytes.byteLength)
        try {
          sock.send(new Uint8Array(msg.bytes))
        } catch {
          finish(1011, "send failed")
        }
      }
    }
  }
  try {
    sock = await transport.openProxySocket(proxyPath)
    if (closed) {
      sock.close()
      return
    }
    sock.onmessage = (payload) => {
      if (closed) return
      if (typeof payload === "string" && payload.startsWith(mark)) {
        const said = JSON.parse(payload.slice(mark.length)) as { protocol?: string; code?: number; reason?: string }
        if (said.code === undefined) port.postMessage({ type: "open", protocol: said.protocol })
        else finish(said.code, said.reason)
      } else if (typeof payload === "string") {
        addTraffic(new TextEncoder().encode(payload).byteLength)
        port.postMessage({ type: "message", text: payload })
      } else {
        addTraffic(payload.byteLength)
        const copy = payload.slice().buffer
        port.postMessage({ type: "message", bytes: copy }, [copy])
      }
    }
    sock.onclose = () => finish(LOST)
  } catch {
    finish(LOST)
  }
}

function installHostListeners(isRelayed: boolean): void {
  if (listenersInstalled || typeof window === "undefined") return
  listenersInstalled = true
  const mode = isRelayed ? "relay" : "direct"
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("message", (event) => {
      const data = event.data as {
        type?: unknown
        path?: unknown
        method?: unknown
        headers?: unknown
        body?: unknown
      } | null
      if (!data || typeof data !== "object") return
      if (data.type === "rove.proxyPing") {
        event.ports[0]?.postMessage({ type: "rove.proxyHost", mode })
        return
      }
      if (data.type === "rove.proxyFetch") {
        const port = event.ports[0]
        const transport = relayTransportInstance()
        if (!port || !transport) {
          port?.postMessage({ type: "error", message: "relay transport unavailable" })
          port?.close()
          return
        }
        void handleSwProxyFetch(data, port, transport)
      }
    })
  }
  if (isRelayed) {
    window.addEventListener("message", (event) => {
      if (event.origin !== window.location.origin) return
      const data = event.data as { type?: unknown; grant?: unknown; path?: unknown; protocols?: unknown } | null
      if (!data || typeof data !== "object" || data.type !== "rove.proxyWsOpen") return
      const port = event.ports[0]
      const transport = relayTransportInstance()
      if (!port || !transport) {
        port?.postMessage({ type: "close", code: 1011, reason: "relay unavailable" })
        port?.close()
        return
      }
      void handleProxyWsOpen(data, port, transport)
    })
  }
}

async function waitForController(): Promise<ServiceWorker | null> {
  if (navigator.serviceWorker.controller) return navigator.serviceWorker.controller
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      navigator.serviceWorker.removeEventListener("controllerchange", onChange)
      resolve(navigator.serviceWorker.controller)
    }, SW_READY_TIMEOUT_MS)
    const onChange = () => {
      window.clearTimeout(timer)
      navigator.serviceWorker.removeEventListener("controllerchange", onChange)
      resolve(navigator.serviceWorker.controller)
    }
    navigator.serviceWorker.addEventListener("controllerchange", onChange, { once: true })
  })
}

async function registeredWorker(): Promise<ServiceWorker | null> {
  const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" })
  await navigator.serviceWorker.ready
  return reg.active ?? (await waitForController())
}

export function ensureProxyWorker(isRelayed = relayed): Promise<boolean> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return Promise.resolve(false)
  installHostListeners(isRelayed)
  if (workerReadyPromise) return workerReadyPromise
  workerReadyPromise = (async () => {
    try {
      const worker = await registeredWorker()
      if (!worker) return false
      const acked = await postToWorker(worker, { type: "rove.proxyHost", mode: isRelayed ? "relay" : "direct" })
      if (!acked) return false
      if (!navigator.serviceWorker.controller) await waitForController()
      workerReady = true
      return true
    } catch {
      workerReadyPromise = null
      workerReady = false
      return false
    }
  })()
  return workerReadyPromise
}

let mediaPage: Promise<string | null> | null = null

export function relayMediaPage(): Promise<string | null> {
  if (mediaPage || !("serviceWorker" in navigator)) return mediaPage ?? Promise.resolve(null)
  installHostListeners(true)
  mediaPage = (async () => {
    const worker = (await registeredWorker()) && (await waitForController())
    if (!worker) return null
    navigator.serviceWorker.addEventListener(
      "controllerchange",
      () => {
        mediaPage = null
      },
      { once: true },
    )
    const reply = await postToWorker(worker, { type: "rove.mediaPing" })
    return (reply as { media?: string } | null)?.media ?? null
  })().catch(() => null)
  return mediaPage
}

export async function requestProxyGrant(
  client: BridgeClient,
  site: Site,
  isRelayed = relayed,
  opts?: { readonly refresh?: boolean; readonly home?: PortHome },
): Promise<LocalProxyGrant> {
  if (isRelayed && !canUseLocalProxy(true, true)) throw new Error("SW_UNAVAILABLE")
  if (isRelayed && inIosApp() && !(await ensureProxyWorker(true))) throw new Error("SW_UNAVAILABLE")
  const known = opts?.refresh ? undefined : grantsBySite.get(siteKey(site, opts?.home))
  const granted = known ?? (await askProxyGrant(client, site, opts?.home))
  if (isRelayed && !inIosApp() && !("outer" in granted && granted.outer)) throw new Error("no preview address")
  grantsBySite.set(siteKey(site, opts?.home), granted)
  if ("origin" in granted) {
    askedBySite.set(siteKey(site, opts?.home), { site, home: opts?.home })
    return granted
  }
  activeGrants.add(granted.grant)
  if (granted.outer) return granted
  if (await ensureProxyWorker(isRelayed)) {
    const worker = navigator.serviceWorker.controller ?? (await navigator.serviceWorker.ready).active
    const port = site.host === "localhost" && !site.tls ? site.port : 0
    if (worker) await postToWorker(worker, { type: "rove.proxyRegisterGrant", grant: granted.grant, port })
  }
  return granted
}

export const askProxyGrant = (client: BridgeClient, site: Site, home?: PortHome): Promise<LocalProxyGrant> =>
  client.request<LocalProxyGrant>("browser.proxyGrant", { ...askedOf(site, home), own: !(relayed && inIosApp()) })

export function buildProxyFrameUrl(
  at: Pick<PathGrant, "basePath" | "outer"> | Pick<PreviewGrant, "origin">,
  targetUrl: string,
): string {
  const parsed = new URL(targetUrl)
  const path = parsed.pathname.startsWith("/") ? parsed.pathname : `/${parsed.pathname}`
  if ("outer" in at && at.outer) return `${at.outer}${OUTER_PAGE}${path}${parsed.search}${parsed.hash}`
  const base = "origin" in at ? at.origin : at.basePath
  return `${base.replace(/\/$/, "")}${path}${parsed.search}${parsed.hash}`
}
