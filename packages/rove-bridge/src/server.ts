import { hostname as osHostname } from "node:os"
import { TASK_ARCHIVED } from "@sma1lboy/rove-core/lib/api-error.ts"
import { type ApiParams, ROVE_API_VERSION } from "@sma1lboy/rove-daemon/daemon/protocol"
import type { Server, ServerWebSocket } from "bun"
import { admit, logDisconnect } from "./admit.ts"
import { DESTRUCTIVE_CORE, DESTRUCTIVE_VERBS, logDestructive, logDestructiveVerb } from "./audit.ts"
import { PAIRED_PREFIX as PHONE_PREFIX, WEB_SUBPROTOCOL, offersWebSubprotocol } from "./auth.ts"
import { batchTabs } from "./batch-tabs.ts"
import { computerName } from "./computer-name.ts"
import { taskPusher } from "./feed.ts"
import { dismissHitsOnlyGates } from "./gates.ts"
import { guestOp } from "./guest.ts"
import { LocalPortProxy, type ProxyWsConn } from "./local-proxy.ts"
import { newTabRequest } from "./new-tab.ts"
import { oneOf } from "./ops/args.ts"
import { AREA_OPS } from "./ops/index.ts"
import { preferredOfferableEngine } from "./ops/settings-engines.ts"
import { taskOpDeps } from "./ops/tasks-shared.ts"
import { pairHello } from "./pair-code.ts"
import { peerOf, sendFrame, viewingFields } from "./peer.ts"
import {
  BRIDGE_PROTOCOL_VERSION,
  BridgeError,
  type Request,
  isCoreOp,
  optBool,
  optInt,
  optStr,
  parseRequest,
  pushEvent,
  requestIdOf,
  responseError,
  responseOk,
  str,
} from "./protocol.ts"
import { routineHook } from "./routine-hook.ts"
import type { BridgeDeps, Conn, SocketConn } from "./server-types.ts"
import { authOp } from "./sign-in.ts"
import { type AttachResult, TerminalForwarder } from "./terminal.ts"
import { serveThemeBundle } from "./theme-bundle.ts"
import { subscription } from "./transcript-subs.ts"
import { serveWebFile } from "./web-static.ts"

export type { BridgeDeps } from "./server-types.ts"

const ENGINES_LIST_CACHE_MS = 2_000

const send = sendFrame

async function handle(
  deps: BridgeDeps,
  localProxy: LocalPortProxy,
  ws: ServerWebSocket<Conn>,
  req: Request,
): Promise<unknown> {
  const { ops } = deps
  const a = req.args
  const conn = ws.data
  const terminal = (): TerminalForwarder => {
    conn.terminal ??= new TerminalForwarder(deps.openPty(), (frame) => send(ws, frame))
    return conn.terminal
  }
  const terminalFor = async (taskId: string): Promise<TerminalForwarder> => {
    const alias = ops.machineOf?.(taskId)
    if (alias === undefined) return terminal()
    if (!deps.openMachinePty) throw new BridgeError("MACHINE_UNREACHABLE", `this bridge cannot reach machine ${alias}`)
    const open = deps.openMachinePty
    let pending = conn.machineTerminals.get(alias)
    if (!pending) {
      pending = open(alias).then((pty) => new TerminalForwarder(pty, (frame) => send(ws, frame)))
      pending.catch(() => conn.machineTerminals.delete(alias))
      conn.machineTerminals.set(alias, pending)
    }
    return pending
  }
  const owner = (stream: string): TerminalForwarder => conn.streamOwner.get(stream) ?? terminal()
  if (DESTRUCTIVE_CORE[req.op]) logDestructive({ log: deps.log, who: conn.who }, req)
  switch (req.op) {
    case "hello":
      deps.phones?.seen(conn.credential, optStr(a, "userAgent"))
      return {
        protocol: BRIDGE_PROTOCOL_VERSION,
        apiVersion: ROVE_API_VERSION,
        roveVersion: deps.roveVersion,
        host: osHostname(),
        name: computerName(),
        peer: conn.peer,
        localProxy: true,
        ...(deps.relayOrigin ? { relay: deps.relayOrigin() } : {}),
      }
    case "browser.proxyGrant": {
      const port = optInt(a, "port", 1, 65535)
      if (port === undefined) throw new BridgeError("BAD_ARGS", "port must be an integer in 1..65535")
      return localProxy.grant(conn.credential, port)
    }
    case "api.invoke": {
      if (!deps.invoke) throw new BridgeError("UNKNOWN_OP", "this bridge does not serve verbs")
      const verb = str(a, "verb")
      const params = a.params ?? {}
      if (typeof params !== "object" || params === null || Array.isArray(params)) {
        throw new BridgeError("BAD_ARGS", "params must be an object keyed by flag name")
      }
      if (Object.hasOwn(DESTRUCTIVE_VERBS, verb)) {
        logDestructiveVerb({ log: deps.log, who: conn.who }, verb, params as Record<string, unknown>)
      }
      const envelope = await deps.invoke(verb, params as ApiParams, optStr(a, "machine"))
      if (envelope.ok) return envelope.result
      throw new BridgeError(envelope.error.code, envelope.error.message, envelope.error)
    }
    case "tasks.subscribe": {
      const snapshot = await deps.feed.current()
      conn.unsubscribeTasks ??= deps.feed.subscribe(taskPusher((frame) => send(ws, frame), a.patches === true))
      conn.unsubscribeTabs ??= deps.tabs?.subscribe((taskIds) => send(ws, pushEvent("tabs", { taskIds }))) ?? null
      return snapshot
    }
    case "tasks.list":
      return deps.feed.refresh()
    case "engines.list": {
      const fresh = !conn.enginesProbed
      conn.enginesProbed = true
      const all = optBool(a, "all")
      const opts = { ...(fresh ? { fresh: true } : { maxAgeMs: ENGINES_LIST_CACHE_MS }), ...(all ? { all: true } : {}) }
      const engines = await ops.engines(opts)
      return { engines, preferred: preferredOfferableEngine(engines, taskOpDeps.preferredEngine(), all) }
    }
    case "repos.list":
      return { repos: await ops.repos() }
    case "task.create":
      return ops.createTask({
        repo: str(a, "repo"),
        engine: optStr(a, "engine"),
        prompt: optStr(a, "prompt"),
        title: optStr(a, "title"),
      })
    case "task.delete":
      return ops.deleteTask(str(a, "taskId"), optBool(a, "force"), optBool(a, "cascade"))
    case "task.land": {
      const strategy = optStr(a, "strategy") ?? "merge"
      if (strategy !== "merge" && strategy !== "squash") throw new BridgeError("BAD_ARGS", "strategy is merge|squash")
      return ops.landTask(str(a, "taskId"), strategy)
    }
    case "task.tabs":
      return { tabs: await ops.tabs(str(a, "taskId")) }
    case "tasks.tabs":
      return batchTabs(ops, a)
    case "tab.new":
      return ops.newTab(str(a, "taskId"), newTabRequest(a))
    case "tab.close":
      await ops.closeTab(str(a, "taskId"), str(a, "tabId"))
      return {}
    case "term.attach": {
      const taskId = str(a, "taskId")
      const tabId = str(a, "tabId")
      const leafId = optStr(a, "leafId")
      if (leafId !== undefined && !/^leaf-\d{1,4}$/.test(leafId))
        throw new BridgeError("BAD_ARGS", "leafId is not a pane id")
      const cols = optInt(a, "cols", 10, 1000)
      const rows = optInt(a, "rows", 4, 500)
      if ((cols === undefined) !== (rows === undefined)) throw new BridgeError("BAD_ARGS", "cols and rows go together")
      const remote = ops.machineOf?.(taskId) !== undefined
      const shown = remote ? null : ops.viewedSession(taskId, tabId)
      const target = shown?.taskId ?? taskId
      const forwarder = await terminalFor(target)
      const cwd = shown?.cwd ?? (await ops.worktreeOf(taskId))
      const shownTab = shown?.tabId ?? tabId
      const size = cols !== undefined && rows !== undefined ? { cols, rows } : undefined
      const acks = optBool(a, "acks")
      const attach = () => forwarder.attach(target, shownTab, cwd, size, leafId, acks)
      const autoRevive = leafId === undefined
      let attached: AttachResult | null = null
      let gone: unknown = null
      try {
        attached = await attach()
      } catch (err) {
        if (!autoRevive || !(err instanceof BridgeError && err.code === "TAB_NOT_LIVE")) throw err
        gone = err
      }
      if (autoRevive && (gone !== null || attached?.alive === false)) {
        if (attached) await forwarder.detach(attached.stream)
        const revived = await ops.reviveTab(target, shownTab).then(
          () => true,
          (err: unknown) => {
            if (err instanceof BridgeError && err.code === TASK_ARCHIVED) throw err
            return false
          },
        )
        if (!revived && gone !== null) throw gone
        attached = await attach()
      }
      if (!attached) throw gone
      conn.streamOwner.set(attached.stream, forwarder)
      return attached
    }
    case "term.input": {
      const data = a.data
      if (typeof data !== "string") throw new BridgeError("BAD_ARGS", "data must be a string")
      await owner(str(a, "stream")).input(str(a, "stream"), data)
      deps.rowStatus?.noteInput(str(a, "stream"), data)
      return {}
    }
    case "term.resize":
      await owner(str(a, "stream")).resize(
        str(a, "stream"),
        optInt(a, "cols", 10, 1000) ?? 80,
        optInt(a, "rows", 4, 500) ?? 24,
      )
      return {}
    case "term.ack":
      conn.streamOwner.get(str(a, "stream"))?.ack(str(a, "stream"), optInt(a, "chars", 0, 1e9) ?? 0)
      return {}
    case "term.detach":
      {
        const stream = str(a, "stream")
        const forwarder = conn.streamOwner.get(stream) ?? conn.terminal
        conn.streamOwner.delete(stream)
        await forwarder?.detach(stream)
      }
      return {}
    case "term.revive": {
      const taskId = str(a, "taskId")
      const tabId = str(a, "tabId")
      const shown = ops.machineOf?.(taskId) !== undefined ? null : ops.viewedSession(taskId, tabId)
      return ops.reviveTab(shown?.taskId ?? taskId, shown?.tabId ?? tabId, optBool(a, "restartExited"))
    }
    case "diff.files":
      return ops.diffFiles(str(a, "taskId"))
    case "diff.file": {
      const scope = oneOf(a, "scope", ["branch", "working", "task", "turn"])
      const flags = [optBool(a, "ignoreWhitespace"), optStr(a, "base"), optBool(a, "content")] as const
      return ops.diffFile(str(a, "taskId"), str(a, "path"), scope, ...flags, optInt(a, "turn", 1, 1e9))
    }
    case "diff.refs":
      return ops.diffRefs(str(a, "taskId"))
    case "attention.dismiss": {
      const taskId = str(a, "taskId")
      const tabId = optStr(a, "tabId")
      const deliveryId = optStr(a, "deliveryId")
      if (
        optStr(a, "gateId") ||
        (!deliveryId && dismissHitsOnlyGates((await deps.feed.current()).attention, taskId, tabId))
      ) {
        throw new BridgeError("GATE_NOT_DISMISSABLE", "a decision is answered with gate.answer, not dismissed")
      }
      await ops.dismissAttention(taskId, tabId, deliveryId)
      return {}
    }
    case "auth.status":
    case "auth.setMode":
      return authOp(deps.signIn, req.op, a, conn.credential)
    case "phone.pair":
      if (!deps.pairPhone) throw new BridgeError("UNSUPPORTED", "this bridge cannot pair a phone")
      return deps.pairPhone()
    case "pairing.pending":
      return { pending: conn.credential.startsWith(PHONE_PREFIX) ? [] : (deps.pairingGate?.list() ?? []) }
    case "pairing.decide":
      if (conn.credential.startsWith(PHONE_PREFIX))
        throw new BridgeError("FORBIDDEN", "a paired device cannot allow another one: answer at the computer")
      return { decided: deps.pairingGate?.decide(str(a, "id"), a.allow === true) ?? false }
    case "phone.list":
      return { phones: deps.phones?.list() ?? [] }
    case "phone.forget":
      return { forgotten: deps.phones?.forget(str(a, "device")) ?? false }
    case "push.key":
      return { publicKey: requirePush(deps).publicKey() }
    case "push.status":
      return { subscribed: requirePush(deps).subscribed(a.endpoint, conn.credential) }
    case "push.subscribe":
      requirePush(deps).subscribe(a.subscription, conn.credential)
      return {}
    case "push.unsubscribe":
      return { removed: requirePush(deps).unsubscribe(a.endpoint, conn.credential) }
    case "ui.viewing": {
      const taskId = a.taskId === null ? null : str(a, "taskId")
      const tabId = taskId === null ? null : (optStr(a, "tabId") ?? null)
      deps.push?.setVisible(conn.viewer, taskId !== null)
      deps.rowStatus?.setViewing(conn.viewer, taskId, tabId, viewingFields(a, conn.peer))
      return {}
    }
    case "guest.share":
    case "guest.stop":
    case "guest.list":
      return guestOp(deps.guests, req.op, a)
    case "transcript.subscribe":
    case "transcript.unsubscribe":
    case "live.subscribe":
    case "live.unsubscribe":
      return subscription(deps, ws, req.op, a)
    default: {
      const spec = (deps.areaOps ?? AREA_OPS)[req.op]
      if (!spec) throw new BridgeError("UNKNOWN_OP", `unknown op: ${req.op}`)
      if (spec.destructive) logDestructive({ log: deps.log, who: conn.who }, req)
      const result = await spec.run(a, {
        api: deps.api,
        progress: (line) => send(ws, pushEvent("op.progress", { id: req.id, line })),
        notify: (event, data) => {
          try {
            send(ws, pushEvent(event, data))
          } catch {}
        },
      })
      if (req.op === "tab.send" && typeof a.taskId === "string") deps.transcripts?.poke(a.taskId)
      if (req.op === "prefs.set") deps.sockets?.broadcast(pushEvent("prefs", {}), ws)
      return result
    }
  }
}

function requirePush(deps: BridgeDeps): NonNullable<BridgeDeps["push"]> {
  if (!deps.push) throw new BridgeError("UNAVAILABLE", "this bridge sends no push notifications")
  return deps.push
}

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
    send(ws, responseOk(req.id, await handle(deps, localProxy, ws, req)))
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

export function startBridgeServer(deps: BridgeDeps, listen: { hostname: string; port: number }): Server<SocketConn> {
  const localProxy = deps.localProxy ?? new LocalPortProxy({ log: deps.log })
  const srv = Bun.serve<SocketConn, never>({
    hostname: listen.hostname,
    port: listen.port,
    maxRequestBodySize: 2 * 1024 * 1024,
    async fetch(req, server) {
      const log = deps.log ?? ((line: string) => console.error(line))
      const from = req.headers.get("cf-connecting-ip") ?? server.requestIP(req)?.address ?? "?"
      if (deps.access) {
        try {
          await deps.access.verify(req.headers.get("cf-access-jwt-assertion"))
        } catch (err) {
          log(`[rove-bridge] 401 from ${from}: Cloudflare Access — ${err instanceof Error ? err.message : String(err)}`)
          return new Response("unauthorized\n", { status: 401 })
        }
      }
      const upgrade = req.headers.get("upgrade")?.toLowerCase() === "websocket"
      if (!upgrade) {
        const hook = await routineHook(deps.api, req, log)
        if (hook) return hook
      }
      if (!upgrade && deps.login) {
        const answer = await deps.login.handle(req, server.requestIP(req)?.address ?? "?")
        if (answer) return answer
      }
      const peer = server.requestIP(req)?.address
      const local = deps.signIn?.opens(req, peer) === true
      if (!upgrade && req.method === "GET" && new URL(req.url).pathname === "/auth") {
        return Response.json({ open: local }, { headers: { "Cache-Control": "no-store" } })
      }
      if (!upgrade) {
        const bundle = await serveThemeBundle(req)
        if (bundle) return bundle
      }
      if (!upgrade && deps.pairingGate && req.method === "POST" && new URL(req.url).pathname === "/pair/hello") {
        return pairHello(req, deps, deps.pairingGate)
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
          const up = localProxy.prepareWebSocket(req, proxied, { relayed })
          if (server.upgrade(req, { data: up.data, headers: up.headers })) return undefined
          return new Response("proxy websocket upgrade failed\n", { status: 400 })
        }
        return localProxy.handleHttp(req, proxied, { relayed })
      }
      if (!upgrade && deps.web) {
        const file = await serveWebFile(deps.web, req, deps.relayOrigin?.())
        if (file) return file
      }
      const who = admit(req, { local, from, log }, deps)
      if (who instanceof Response) return who
      const data: Conn = {
        peer: peerOf(req, peer, deps),
        viewer: `bridge-${++nextViewer}`,
        who: `device=${who.name} from=${from}`,
        credential: who.credential,
        openedAt: Date.now(),
        lastOp: "",
        enginesProbed: false,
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
      const headers = offersWebSubprotocol(req) ? { "Sec-WebSocket-Protocol": WEB_SUBPROTOCOL } : undefined
      if (server.upgrade(req, { data, headers })) return undefined
      return new Response("rove-bridge speaks WebSocket only\n", { status: 426 })
    },
    websocket: {
      open(ws) {
        if (isProxyWs(ws)) {
          localProxy.openProxySocket(ws)
          return
        }
        const client = ws as ServerWebSocket<Conn>
        deps.sockets?.add(client)
        client.data.unsubscribeNotices = deps.notices?.subscribe((n) => send(client, pushEvent("notice", n))) ?? null
        client.data.unsubscribePrompts = deps.prompts?.subscribe((p) => send(client, pushEvent("prompt", p))) ?? null
        client.data.unsubscribePanels = deps.panels?.subscribe((p) => send(client, pushEvent("panel", p))) ?? null
        client.data.unsubscribeEngineEvents =
          deps.engineEvents?.subscribe((e) => send(client, pushEvent("engine.event", e))) ?? null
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
      },
      maxPayloadLength: 8 * 1024 * 1024,
      perMessageDeflate: deps.tokenInQuery !== true,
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
        const client = ws as ServerWebSocket<Conn>
        if (!client.data.peer.local) logDisconnect(client.data, code, deps.log)
        deps.sockets?.remove(client)
        deps.phones?.seen(client.data.credential)
        deps.rowStatus?.setViewing(client.data.viewer, null, null)
        deps.push?.setVisible(client.data.viewer, false)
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
      },
    },
  })
  localProxy.blockPort(srv.port)
  return srv
}
