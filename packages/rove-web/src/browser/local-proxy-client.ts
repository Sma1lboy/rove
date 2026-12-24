import type { BridgeClient } from "../bridge.ts"
import { MAX_RELAY_PROXY_BODY_BYTES } from "../relay/relay-adapters.ts"
import {
  type RelayProxySocket,
  type RelayTransport,
  relayTransportInstance,
  relayed,
} from "../relay/relay-transport.ts"
import { createStore } from "../store.ts"

export interface PathGrant {
  readonly grant: string
  readonly port: number
  readonly basePath: string
  readonly sealed?: boolean
}

export interface PreviewGrant {
  readonly port: number
  readonly origin: string
  readonly ticket: string
  readonly asked: number
}

export type LocalProxyGrant = PathGrant | PreviewGrant

const SW_READY_TIMEOUT_MS = 4000
const WS_PROTO_PARAM = "_rove_wsp"
const APPROVED_PORTS_KEY = "rove.proxyPorts.v1"
const DEFAULT_HOST_SCOPE = "default"
const MAX_PORTS_PER_HOST = 64

const approvedByHost = new Map<string, Set<number>>()
let approvedLoaded = false
const grantsByPort = new Map<number, LocalProxyGrant>()
const activeGrants = new Map<string, number>()
const watchedClients = new WeakSet<BridgeClient>()

export const proxyTrafficBytes = createStore(0)
export const proxyGrantEpoch = createStore(0)

let listenersInstalled = false
let workerReady = false
let workerReadyPromise: Promise<boolean> | null = null

function hostScope(hostKey?: string): string {
  const trimmed = hostKey?.trim()
  if (trimmed) return trimmed
  if (typeof location !== "undefined" && location.origin && location.origin !== "null") return location.origin
  return DEFAULT_HOST_SCOPE
}

function hydrateApprovedPorts(): void {
  if (approvedLoaded) return
  approvedLoaded = true
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(APPROVED_PORTS_KEY) : null
    if (!raw) return
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return
    for (const [scope, list] of Object.entries(parsed as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue
      const set = new Set<number>()
      for (const item of list) {
        if (typeof item === "number" && Number.isInteger(item) && item >= 1 && item <= 65535) {
          set.add(item)
          if (set.size >= MAX_PORTS_PER_HOST) break
        }
      }
      if (set.size > 0) approvedByHost.set(scope, set)
    }
  } catch {}
}

function persistApprovedPorts(): void {
  try {
    if (typeof localStorage === "undefined") return
    const out: Record<string, number[]> = {}
    for (const [scope, set] of approvedByHost) {
      if (set.size > 0) out[scope] = [...set]
    }
    if (Object.keys(out).length === 0) localStorage.removeItem(APPROVED_PORTS_KEY)
    else localStorage.setItem(APPROVED_PORTS_KEY, JSON.stringify(out))
  } catch {}
}

export function approveProxyPort(port: number, hostKey?: string): void {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return
  hydrateApprovedPorts()
  const scope = hostScope(hostKey)
  let set = approvedByHost.get(scope)
  if (!set) {
    set = new Set<number>()
    approvedByHost.set(scope, set)
  }
  if (set.has(port)) return
  set.add(port)
  while (set.size > MAX_PORTS_PER_HOST) {
    const oldest = set.values().next().value
    if (oldest === undefined) break
    set.delete(oldest)
  }
  persistApprovedPorts()
}

export function isProxyPortApproved(port: number, hostKey?: string): boolean {
  hydrateApprovedPorts()
  const scope = hostScope(hostKey)
  if (approvedByHost.get(scope)?.has(port)) return true
  if (hostKey && approvedByHost.get(hostScope(undefined))?.has(port)) return true
  return approvedByHost.get(DEFAULT_HOST_SCOPE)?.has(port) === true
}

export function revokeApprovedProxyPort(port: number, hostKey?: string): void {
  hydrateApprovedPorts()
  let changed = false
  const scopes = hostKey ? [hostScope(hostKey), hostScope(undefined), DEFAULT_HOST_SCOPE] : [hostScope(undefined)]
  for (const scope of scopes) {
    const set = approvedByHost.get(scope)
    if (set?.delete(port)) {
      changed = true
      if (set.size === 0) approvedByHost.delete(scope)
    }
  }
  if (changed) persistApprovedPorts()
}

export function listApprovedProxyPorts(hostKey?: string): number[] {
  hydrateApprovedPorts()
  return [...(approvedByHost.get(hostScope(hostKey)) ?? [])].sort((a, b) => a - b)
}

export function cachedProxyGrant(port: number): LocalProxyGrant | undefined {
  return grantsByPort.get(port)
}

export function readyProxyGrant(port: number): LocalProxyGrant | undefined {
  const grant = grantsByPort.get(port)
  return grant && ("origin" in grant || grant.sealed || workerReady) ? grant : undefined
}

export function resetProxyGrants(): void {
  grantsByPort.clear()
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
}

export function resetProxyMemoryForTest(): void {
  approvedByHost.clear()
  approvedLoaded = false
  grantsByPort.clear()
  activeGrants.clear()
  workerReady = false
  workerReadyPromise = null
}

export function clearProxyTestState(): void {
  resetProxyMemoryForTest()
  proxyTrafficBytes.set(0)
  proxyGrantEpoch.set(0)
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(APPROVED_PORTS_KEY)
  } catch {}
}

export function canUseLocalProxy(isRelayed = relayed): boolean {
  return (
    !isRelayed || (Boolean(Reflect.get(globalThis, "webkit")?.messageHandlers?.port) && "serviceWorker" in navigator)
  )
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

async function handleSwProxyFetch(
  data: { path?: unknown; method?: unknown; headers?: unknown; body?: unknown },
  port: MessagePort,
  transport: RelayTransport,
): Promise<void> {
  const path = typeof data.path === "string" ? data.path : ""
  const recording = /^\/media\/[\w-]{32}$/.test(path)
  if (!recording && !(canUseLocalProxy(true) && path.startsWith("/__port/"))) {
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

async function handleProxyWsOpen(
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
  if (protocols.length > 0) url.searchParams.set(WS_PROTO_PARAM, protocols.join(","))
  const proxyPath = `/__port/${grant}${url.pathname}${url.search}`
  let sock: RelayProxySocket | null = null
  let closed = false
  const finish = (code = 1000, reason = "") => {
    if (closed) return
    closed = true
    try {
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
      if (typeof payload === "string") {
        addTraffic(new TextEncoder().encode(payload).byteLength)
        port.postMessage({ type: "message", text: payload })
      } else {
        addTraffic(payload.byteLength)
        const copy = payload.slice().buffer
        port.postMessage({ type: "message", bytes: copy }, [copy])
      }
    }
    sock.onclose = () => finish(1000, "")
    port.postMessage({ type: "open", protocol: protocols[0] ?? "" })
  } catch {
    port.postMessage({ type: "error" })
    finish(1011, "upstream websocket failed")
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
  port: number,
  isRelayed = relayed,
  opts?: { readonly refresh?: boolean },
): Promise<LocalProxyGrant> {
  if (!canUseLocalProxy(isRelayed)) throw new Error("SW_UNAVAILABLE")
  if (isRelayed && !(await ensureProxyWorker(true))) throw new Error("SW_UNAVAILABLE")
  const known = opts?.refresh ? undefined : grantsByPort.get(port)
  const granted = known ?? (await askProxyGrant(client, port))
  grantsByPort.set(port, granted)
  if ("origin" in granted || granted.sealed) return granted
  activeGrants.set(granted.grant, port)
  if (await ensureProxyWorker(isRelayed)) {
    const worker = navigator.serviceWorker.controller ?? (await navigator.serviceWorker.ready).active
    if (worker) await postToWorker(worker, { type: "rove.proxyRegisterGrant", grant: granted.grant, port })
  }
  return granted
}

export const askProxyGrant = (client: BridgeClient, port: number): Promise<LocalProxyGrant> =>
  client.request<LocalProxyGrant>("browser.proxyGrant", { port, own: true })

export function buildProxyFrameUrl(
  at: Pick<PathGrant, "basePath"> | Pick<PreviewGrant, "origin">,
  targetUrl: string,
): string {
  const parsed = new URL(targetUrl)
  const path = parsed.pathname.startsWith("/") ? parsed.pathname : `/${parsed.pathname}`
  const base = "origin" in at ? at.origin : at.basePath
  return `${base.replace(/\/$/, "")}${path}${parsed.search}${parsed.hash}`
}
