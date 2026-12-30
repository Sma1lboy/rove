import { isLoopbackHost } from "@sma1lboy/rove-daemon/daemon/infra/frame-check.ts"
import type { Server, ServerWebSocket } from "bun"
import { admit, logDisconnect } from "../auth/admit.ts"
import { WEB_SUBPROTOCOL, offersWebSubprotocol } from "../auth/auth.ts"
import { LOCAL_CREDENTIAL } from "../auth/local-access.ts"
import { pairHello } from "../auth/pair-code.ts"
import { computerName } from "../computer-name.ts"
import { EVERY_INTERFACE } from "../feeds/spaces/space-presence.ts"
import { AREA_OPS } from "../ops/index.ts"
import { serveThemeBundle } from "../theme/theme-bundle.ts"
import { directOffer } from "./direct/hub.ts"
import { whileInUse } from "./follow.ts"
import { inboxHook } from "./inbox-hook.ts"
import { LocalPortProxy, type ProxyWsConn } from "./local-proxy.ts"
import { OWNER_WAITING_MAX, sendAnswer } from "./outgoing.ts"
import { peerOf, sendFrame } from "./peer.ts"
import {
  BridgeError,
  type Request,
  isCoreOp,
  parseRequest,
  pushEvent,
  requestIdOf,
  responseError,
  responseOk,
} from "./protocol.ts"
import { routineHook } from "./routine-hook.ts"
import { sendPost } from "./send-post.ts"
import { handleRequest } from "./server-handle.ts"
import type { BridgeDeps, Conn, SocketConn } from "./server-types.ts"
import { serveWebFile } from "./web-static.ts"

export type { BridgeDeps } from "./server-types.ts"

const send = sendFrame

async function onMessage(
  deps: BridgeDeps,
  localProxy: LocalPortProxy,
  ws: ServerWebSocket<Conn>,
  raw: string,
): Promise<void> {
  let req: Request
  const area = deps.areaOps ?? AREA_OPS
  try {
    req = parseRequest(raw, (op) => isCoreOp(op) || Object.hasOwn(area, op))
  } catch (err) {
    const e = err instanceof BridgeError ? err : new BridgeError("BAD_FRAME", String(err))
    send(ws, responseError(requestIdOf(err), e.code, e.message))
    return
  }
  ws.data.lastOp = req.op
  try {
    const frame = responseOk(req.id, await whileInUse(req.op, () => handleRequest(deps, localProxy, ws, req)))
    sendAnswer(ws, req.id, frame, ws.data.takesPieces, !ws.data.peer.local)
  } catch (err) {
    const code = err instanceof BridgeError ? err.code : "INTERNAL"
    const detail = err instanceof BridgeError ? err.detail : undefined
    send(ws, responseError(req.id, code, err instanceof Error ? err.message : String(err), detail))
  }
}

function isProxyWs(ws: ServerWebSocket<SocketConn>): ws is ServerWebSocket<ProxyWsConn> {
  return "kind" in ws.data && ws.data.kind === "proxy"
}

let nextViewer = 0

function createConnectionData(
  req: globalThis.Request,
  peer: string | undefined,
  who: { readonly name: string; readonly credential: string },
  from: string,
  deps: BridgeDeps,
): Conn {
  const resolvedPeer = peerOf(req, peer, deps)
  return {
    peer: resolvedPeer,
    viewer: `bridge-${++nextViewer}`,
    who: `device=${who.name} from=${from}`,
    device: who.name,
    credential: who.credential,
    pageOrigin: deps.tokenInQuery === true ? null : req.headers.get("origin"),
    openedAt: Date.now(),
    closed: new AbortController(),
    lastOp: "",
    space: null,
    enginesProbed: false,
    nativeBrowser: resolvedPeer.nativeBrowser === true,
    takesPieces: false,
    terminal: null,
    machineTerminals: new Map(),
    streamOwner: new Map(),
    unsubscribeTasks: null,
    unsubscribeTabs: null,
    unsubscribeNotices: null,
    unsubscribeMods: null,
    unsubscribePrompts: null,
    unsubscribeDispatches: null,
    unsubscribePanels: null,
    unsubscribeEngineEvents: null,
    transcriptSubs: new Map(),
  }
}

async function handleNonUpgradeHttp(
  req: globalThis.Request,
  server: Server<SocketConn>,
  deps: BridgeDeps,
  localProxy: LocalPortProxy,
  local: boolean,
  from: string,
  log: (line: string) => void,
): Promise<Response | null> {
  const hook = (await routineHook(deps.api, req, log)) ?? (await inboxHook(deps.api, req, log))
  if (hook) return hook
  if (deps.login) {
    const answer = await deps.login.handle(req, server.requestIP(req)?.address ?? "?")
    if (answer) return answer
  }
  if (req.method === "GET" && new URL(req.url).pathname === "/auth") {
    return Response.json({ open: local }, { headers: { "Cache-Control": "no-store" } })
  }
  const media = await localProxy.media.serve(req, () => server.timeout(req, 0), deps.mediaBudget)
  if (media) return media
  const bundle = await serveThemeBundle(req)
  if (bundle) return bundle
  if (deps.pairingGate && req.method === "POST" && new URL(req.url).pathname === "/pair/hello") {
    return pairHello(req, deps, deps.pairingGate)
  }
  if (req.method === "POST" && new URL(req.url).pathname === "/send") {
    return sendPost(req, { local, from, log }, deps)
  }
  if (deps.direct && req.method === "POST" && new URL(req.url).pathname === "/rtc") {
    return directOffer(req, { local, from, log }, deps)
  }
  return null
}

async function handleFetch(
  req: globalThis.Request,
  server: Server<SocketConn>,
  deps: BridgeDeps,
  localProxy: LocalPortProxy,
): Promise<Response | undefined> {
  const log = deps.log ?? ((line: string) => console.error(line))
  const from = req.headers.get("cf-connecting-ip") ?? server.requestIP(req)?.address ?? "?"
  if (deps.directIngress && !(req.headers.get("upgrade") && new URL(req.url).pathname === "/ws")) {
    return new Response("not found\n", { status: 404 })
  }
  if (deps.access) {
    try {
      await deps.access.verify(req.headers.get("cf-access-jwt-assertion"))
    } catch (err) {
      log(`[rove-bridge] 401 from ${from}: Cloudflare Access — ${err instanceof Error ? err.message : String(err)}`)
      return new Response("unauthorized\n", { status: 401 })
    }
  }
  const previewed = localProxy.previews.placeOfHost(req.headers.get("host"))
  if (previewed !== null) {
    return localProxy.previews.answer(req, server, previewed, `https://${req.headers.get("host")?.toLowerCase()}`)
  }
  if (localProxy.previews.isStray(req.headers.get("host"), deps.publicHost ?? null)) {
    return new Response("not found\n", { status: 404 })
  }
  const upgrade = req.headers.get("upgrade")?.toLowerCase() === "websocket"
  const peer = server.requestIP(req)?.address
  const local = deps.signIn?.opens(req, peer) === true
  if (!upgrade) {
    const early = await handleNonUpgradeHttp(req, server, deps, localProxy, local, from, log)
    if (early) return early
  }
  const relayed = deps.tokenInQuery === true
  const proxied = localProxy.resolveRequest(req, {
    publicHost: deps.publicHost,
    allowRefererFallback: !upgrade && !relayed,
    relayed,
  })
  if (proxied instanceof Response) return proxied
  if (proxied !== null) {
    if (upgrade) {
      const refused = localProxy.refusesSocket(proxied.place)
      if (refused) return refused
      const up = localProxy.prepareWebSocket(req, proxied, { relayed })
      if (server.upgrade(req, { data: up.data, headers: up.headers })) return undefined
      return new Response("proxy websocket upgrade failed\n", { status: 400 })
    }
    return localProxy.handleHttp(req, proxied, { relayed })
  }
  if (!upgrade && deps.web) {
    const file = await serveWebFile(deps.web, req, deps.relayOrigin?.(), deps.frameAncestors)
    if (file) return file
  }
  const who = admit(req, { local, from, log }, deps)
  if (who instanceof Response) return who
  const data = createConnectionData(req, peer, who, from, deps)
  const headers = offersWebSubprotocol(req) ? { "Sec-WebSocket-Protocol": WEB_SUBPROTOCOL } : undefined
  if (server.upgrade(req, { data, headers })) return undefined
  return new Response("rove-bridge speaks WebSocket only\n", { status: 426 })
}

function openClientSocket(deps: BridgeDeps, client: ServerWebSocket<Conn>): void {
  deps.sockets?.add(client)
  client.data.unsubscribeNotices = deps.notices?.subscribe((n) => send(client, pushEvent("notice", n))) ?? null
  client.data.unsubscribePrompts = deps.prompts?.subscribe((p) => send(client, pushEvent("prompt", p))) ?? null
  client.data.unsubscribePanels = deps.panels?.subscribe((p) => send(client, pushEvent("panel", p))) ?? null
  client.data.unsubscribeEngineEvents =
    deps.engineEvents?.subscribe((e) => send(client, pushEvent("engine.event", e))) ?? null
  const { device, credential } = client.data
  client.data.space =
    deps.spaces?.join({ device, name: credential === LOCAL_CREDENTIAL ? computerName() : device }, (event, data) =>
      send(client, pushEvent(event, data)),
    ) ?? null
  if (deps.mods) {
    send(client, pushEvent("mods", { panes: deps.mods.current() }))
    client.data.unsubscribeMods = deps.mods.subscribe((panes) => send(client, pushEvent("mods", { panes })))
  }
  if (deps.dispatches) {
    const now = deps.dispatches.current()
    if (now) send(client, pushEvent("dispatch", now))
    client.data.unsubscribeDispatches = deps.dispatches.subscribe((snapshot) =>
      send(client, pushEvent("dispatch", snapshot)),
    )
  }
}

function closeClientSocket(deps: BridgeDeps, client: ServerWebSocket<Conn>, code: number): void {
  if (!client.data.peer.local) logDisconnect(client.data, code, deps.log)
  client.data.closed.abort()
  deps.sockets?.remove(client)
  deps.phones?.seen(client.data.credential)
  deps.rowStatus?.setViewing(client.data.viewer, null, null)
  deps.push?.setVisible(client.data.viewer, false)
  client.data.space?.leave()
  client.data.unsubscribeTasks?.()
  client.data.unsubscribeTabs?.()
  client.data.unsubscribeNotices?.()
  client.data.unsubscribeMods?.()
  client.data.unsubscribePrompts?.()
  client.data.unsubscribeDispatches?.()
  client.data.unsubscribePanels?.()
  client.data.unsubscribeEngineEvents?.()
  for (const unsub of client.data.transcriptSubs.values()) unsub()
  client.data.transcriptSubs.clear()
  client.data.terminal?.dispose()
  for (const pending of client.data.machineTerminals.values()) {
    pending.then(
      (forwarder) => forwarder.dispose(),
      () => {},
    )
  }
}

export function startBridgeServer(deps: BridgeDeps, listen: { hostname: string; port: number }): Server<SocketConn> {
  const localProxy = deps.localProxy ?? new LocalPortProxy({ log: deps.log })
  const srv = Bun.serve<SocketConn, never>({
    hostname: listen.hostname,
    port: listen.port,
    maxRequestBodySize: 2 * 1024 * 1024,
    async fetch(req, server) {
      const res = await handleFetch(req, server, deps, localProxy)
      res?.headers.set("Connection", "close")
      return res
    },
    websocket: {
      open(ws) {
        if (isProxyWs(ws)) {
          localProxy.openProxySocket(ws)
          return
        }
        openClientSocket(deps, ws as ServerWebSocket<Conn>)
      },
      maxPayloadLength: 8 * 1024 * 1024,
      backpressureLimit: OWNER_WAITING_MAX,
      perMessageDeflate: deps.tokenInQuery !== true && !deps.directIngress,
      message(ws, message) {
        if (isProxyWs(ws)) {
          localProxy.messageProxySocket(ws, message)
          return
        }
        void onMessage(
          deps,
          localProxy,
          ws as ServerWebSocket<Conn>,
          typeof message === "string" ? message : message.toString("utf8"),
        )
      },
      close(ws, code, reason) {
        if (isProxyWs(ws)) {
          localProxy.closeProxySocket(ws, code, reason)
          return
        }
        closeClientSocket(deps, ws as ServerWebSocket<Conn>, code)
      },
    },
  })
  localProxy.blockPort(srv.port)
  if (deps.tokenInQuery !== true && !deps.directIngress) {
    localProxy.previews.serveOn(listen.hostname)
    if (isLoopbackHost(listen.hostname) || EVERY_INTERFACE.includes(listen.hostname))
      localProxy.localhostPort = srv.port
  }
  return srv
}
