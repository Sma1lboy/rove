import { hostname as osHostname } from "node:os"
import { openFileHere } from "@sma1lboy/rove-client/worktree/file-part.ts"
import { TASK_ARCHIVED } from "@sma1lboy/rove-core/lib/pure/api-error.ts"
import { isRemoteWorkspace } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { type ApiParams, ROVE_API_VERSION } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { ServerWebSocket } from "bun"
import { DESTRUCTIVE_CORE, DESTRUCTIVE_VERBS, logDestructive, logDestructiveVerb } from "../auth/audit.ts"
import { guestOp } from "../auth/guest.ts"
import { pairingOp } from "../auth/pair-code.ts"
import { participantOp } from "../auth/participants.ts"
import { authOp } from "../auth/sign-in.ts"
import { warmComputerName } from "../computer-name.ts"
import { batchTabs } from "../feeds/batch-tabs.ts"
import { taskPusher } from "../feeds/feed.ts"
import { dismissHitsOnlyGates } from "../feeds/gates.ts"
import { newTabRequest } from "../feeds/new-tab.ts"
import { packRows } from "../feeds/packed/pack.ts"
import { type AttachResult, TerminalForwarder } from "../feeds/terminal.ts"
import { subscription } from "../feeds/transcript-subs.ts"
import { oneOf } from "../ops/args.ts"
import { switchSettled } from "../ops/bots/bot-engine-switch.ts"
import { AREA_OPS, servedOp } from "../ops/index.ts"
import { claimInput } from "../ops/session/input-once.ts"
import { pagePorts } from "../ops/session/panel.ts"
import { preferredOfferableEngine } from "../ops/settings/settings-engines.ts"
import { listBuiltinMods } from "../ops/settings/settings.ts"
import { optEffort, optModel, taskOpDeps } from "../ops/tasks/tasks-shared.ts"
import { widgetOp } from "../widgets/widget-ops.ts"
import type { LocalPortProxy } from "./local-proxy.ts"
import { isDesktopUserAgent, sendFrame, viewingFields } from "./peer.ts"
import { placeAsked } from "./preview/asked.ts"
import {
  BRIDGE_PROTOCOL_VERSION,
  BridgeError,
  type Pasted,
  type Request,
  optBool,
  optInt,
  optStr,
  pushEvent,
  str,
} from "./protocol.ts"
import { runTabSend, sendOnce } from "./send-post.ts"
import type { BridgeDeps, Conn } from "./server-types.ts"

const ENGINES_LIST_CACHE_MS = 2_000
const UNHANDLED = Symbol("unhandled")

function requirePush(deps: BridgeDeps): NonNullable<BridgeDeps["push"]> {
  if (!deps.push) throw new BridgeError("UNAVAILABLE", "this bridge sends no push notifications")
  return deps.push
}

function createTerminalAccess(deps: BridgeDeps, ws: ServerWebSocket<Conn>) {
  const conn = ws.data
  const terminal = (): TerminalForwarder => {
    conn.terminal ??= new TerminalForwarder(deps.openPty(), (frame) => sendFrame(ws, frame))
    return conn.terminal
  }
  const terminalFor = async (taskId: string): Promise<TerminalForwarder> => {
    const alias = deps.ops.machineOf?.(taskId)
    if (alias === undefined) return terminal()
    if (!deps.openMachinePty) throw new BridgeError("MACHINE_UNREACHABLE", `this bridge cannot reach machine ${alias}`)
    const open = deps.openMachinePty
    let pending = conn.machineTerminals.get(alias)
    if (!pending) {
      pending = open(alias).then((pty) => new TerminalForwarder(pty, (frame) => sendFrame(ws, frame)))
      pending.catch(() => conn.machineTerminals.delete(alias))
      conn.machineTerminals.set(alias, pending)
    }
    return pending
  }
  const owner = (stream: string): TerminalForwarder => conn.streamOwner.get(stream) ?? terminal()
  return { terminalFor, owner }
}

async function handleApiInvoke(deps: BridgeDeps, conn: Conn, a: Request["args"]): Promise<unknown> {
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

function paneArg(a: Request["args"]): string | undefined {
  const leafId = optStr(a, "leafId")
  if (leafId !== undefined && !/^leaf-\d{1,4}$/.test(leafId))
    throw new BridgeError("BAD_ARGS", "leafId is not a pane id")
  return leafId
}

async function handleTermPaste(
  { ops }: BridgeDeps,
  terminalFor: (taskId: string) => Promise<TerminalForwarder>,
  a: Request["args"],
): Promise<Pasted> {
  const taskId = str(a, "taskId")
  const tabId = str(a, "tabId")
  const text = str(a, "text")
  const pane = paneArg(a)
  const leafId = pane === "leaf-1" ? undefined : pane
  const shown = ops.machineOf?.(taskId) !== undefined ? null : ops.viewedSession(taskId, tabId)
  const target = shown?.taskId ?? taskId
  const tab = shown?.tabId ?? tabId
  const stream = leafId ? `${target}::${tab}::${leafId}` : `${target}::${tab}`
  const forwarder = await terminalFor(target)
  return forwarder.paste(stream, text, (pid, command) =>
    ops.paneReader({ taskId: target, tabId: tab, leafId, pid, command }),
  )
}

async function handleTermAttach(
  deps: BridgeDeps,
  conn: Conn,
  terminalFor: (taskId: string) => Promise<TerminalForwarder>,
  a: Request["args"],
): Promise<AttachResult> {
  const { ops } = deps
  const taskId = str(a, "taskId")
  const tabId = str(a, "tabId")
  const leafId = paneArg(a)
  const cols = optInt(a, "cols", 10, 1000)
  const rows = optInt(a, "rows", 4, 500)
  if ((cols === undefined) !== (rows === undefined)) throw new BridgeError("BAD_ARGS", "cols and rows go together")
  const remote = ops.machineOf?.(taskId) !== undefined
  const shown = remote ? null : ops.viewedSession(taskId, tabId)
  const target = shown?.taskId ?? taskId
  const [forwarder, cwd] = await Promise.all([
    terminalFor(target),
    shown?.cwd !== undefined ? Promise.resolve(shown.cwd) : ops.worktreeOf(taskId),
  ])
  const shownTab = shown?.tabId ?? tabId
  const size = cols !== undefined && rows !== undefined ? { cols, rows } : undefined
  const acks = optBool(a, "acks")
  const tabState = !remote && leafId === undefined ? deps.rowStatus?.current?.()?.[target]?.tabs?.[shownTab] : undefined
  const knownLive = tabState?.alive === true && tabState.restored !== true && !ops.reopening?.(target, shownTab)
  const attach = (skipList: boolean) =>
    forwarder.attach(target, shownTab, cwd, size, leafId, acks, skipList ? { knownLive: true } : undefined)
  const autoRevive = leafId === undefined
  let attached: AttachResult | null = null
  let gone: unknown = null
  try {
    attached = await attach(knownLive)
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
    attached = await attach(false)
  }
  if (!attached) throw gone
  conn.streamOwner.set(attached.stream, forwarder)
  return attached
}

async function handleTermOp(deps: BridgeDeps, ws: ServerWebSocket<Conn>, req: Request): Promise<unknown> {
  const { ops } = deps
  const a = req.args
  const conn = ws.data
  const { terminalFor, owner } = createTerminalAccess(deps, ws)
  switch (req.op) {
    case "term.attach":
      return handleTermAttach(deps, conn, terminalFor, a)
    case "term.paste":
      return handleTermPaste(deps, terminalFor, a)
    case "term.input": {
      const data = a.data
      if (typeof data !== "string") throw new BridgeError("BAD_ARGS", "data must be a string")
      const undo = claimInput(optStr(a, "from"), optInt(a, "seq", 1, 1e12), a.again === true)
      if (undo === "done") return {}
      await owner(str(a, "stream"))
        .input(str(a, "stream"), data)
        .catch((err: unknown) => {
          undo()
          throw err
        })
      deps.rowStatus?.noteInput(str(a, "stream"), data)
      return {}
    }
    case "term.card": {
      const stream = str(a, "stream")
      const protocol = optStr(a, "protocol")
      const id = optStr(a, "id")
      if (typeof a.keys !== "string") return owner(stream).readCard(stream, protocol, id)
      if (id === undefined) throw new BridgeError("BAD_ARGS", "a press names the card it is for")
      const option = optInt(a, "option", 0, 99)
      const done = await owner(stream).pressCard(stream, protocol, { id, keys: a.keys, option })
      if (done.pressed) deps.rowStatus?.noteInput(stream, a.keys)
      return done
    }
    case "term.resize":
      await owner(str(a, "stream")).resize(
        str(a, "stream"),
        optInt(a, "cols", 10, 1000) ?? 80,
        optInt(a, "rows", 4, 500) ?? 24,
      )
      return {}
    case "term.colors":
      return owner(str(a, "stream")).colors(str(a, "stream"), str(a, "foreground"), str(a, "background"))
    case "term.ack":
      conn.streamOwner.get(str(a, "stream"))?.ack(str(a, "stream"), optInt(a, "chars", 0, 1e9) ?? 0)
      return {}
    case "term.detach": {
      const stream = str(a, "stream")
      const forwarder = conn.streamOwner.get(stream) ?? conn.terminal
      conn.streamOwner.delete(stream)
      await forwarder?.detach(stream)
      return {}
    }
    case "term.revive": {
      const taskId = str(a, "taskId")
      const tabId = str(a, "tabId")
      await switchSettled(taskId, tabId)
      const shown = ops.machineOf?.(taskId) !== undefined ? null : ops.viewedSession(taskId, tabId)
      return ops.reviveTab(shown?.taskId ?? taskId, shown?.tabId ?? tabId, optBool(a, "restartExited"))
    }
    default:
      return UNHANDLED
  }
}

async function handleTaskAndDiffOp(deps: BridgeDeps, ws: ServerWebSocket<Conn>, req: Request): Promise<unknown> {
  const { ops } = deps
  const a = req.args
  const conn = ws.data
  switch (req.op) {
    case "tasks.subscribe": {
      const snapshot = await deps.feed.current()
      conn.unsubscribeTasks ??= deps.feed.subscribe(taskPusher((frame) => sendFrame(ws, frame), a.patches === true))
      conn.unsubscribeTabs ??= deps.tabs?.subscribe((taskIds) => sendFrame(ws, pushEvent("tabs", { taskIds }))) ?? null
      const { archived: _later, ...first } = snapshot
      const reply = {
        ...(a.archived === "later" ? first : snapshot),
        ...(a.builtinMods === true ? { builtinMods: listBuiltinMods().mods } : {}),
      }
      return a.packed === true ? packRows(reply) : reply
    }
    case "tasks.archived": {
      const { archived = [], archivedKey } = await deps.feed.current()
      return a.packed === true ? packRows({ archivedKey, archived }) : { archivedKey, archived }
    }
    case "tasks.list":
      return deps.feed.refresh()
    case "engines.list": {
      const fresh = !conn.enginesProbed
      conn.enginesProbed = true
      const all = optBool(a, "all")
      let modelsPending = false
      const opts = {
        ...(fresh ? { fresh: true } : { maxAgeMs: ENGINES_LIST_CACHE_MS }),
        ...(all ? { all: true } : {}),
        onModelsPending: () => {
          modelsPending = true
        },
      }
      const engines = await ops.engines(opts)
      const reply = {
        engines,
        preferred: preferredOfferableEngine(engines, taskOpDeps.preferredEngine(), all),
        ...(modelsPending ? { modelsPending } : {}),
      }
      const replyKey = Bun.hash(JSON.stringify(reply)).toString(36)
      return a.known === replyKey ? { unchanged: true } : { ...reply, replyKey }
    }
    case "repos.list":
      return { repos: await ops.repos() }
    case "task.create":
      return ops.createTask({
        repo: str(a, "repo"),
        engine: optStr(a, "engine"),
        prompt: optStr(a, "prompt"),
        title: optStr(a, "title"),
        model: optModel(a),
        effort: optEffort(a),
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
    case "diff.files":
      return ops.diffFiles(str(a, "taskId"), optBool(a, "refresh"))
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
    default:
      return UNHANDLED
  }
}

async function handleAreaOp(deps: BridgeDeps, ws: ServerWebSocket<Conn>, req: Request): Promise<unknown> {
  const conn = ws.data
  const spec = servedOp(deps.areaOps ?? AREA_OPS, req.op, conn.peer.local)
  if (spec.destructive) logDestructive({ log: deps.log, who: conn.who }, req)
  if (req.op === "tab.send") return runTabSend(deps, req.args, conn.streamOwner)
  if (req.op === "ui.promptReply" && typeof req.args.promptId === "string") deps.prompts?.settle(req.args.promptId)
  const run = () =>
    spec.run(req.args, {
      api: deps.api,
      signal: conn.closed.signal,
      space: conn.space,
      progress: (line) => sendFrame(ws, pushEvent("op.progress", { id: req.id, line })),
      notify: (event, data) => {
        try {
          sendFrame(ws, pushEvent(event, data))
        } catch {}
      },
    })
  const result = await (req.op === "bots.groupSend" ? sendOnce(req.args, run) : run())
  if (req.op === "engine.install") await deps.ops.engines({ fresh: true })
  if (req.op === "prefs.set") deps.sockets?.broadcast(pushEvent("prefs", {}), ws)
  return result
}

export async function handleRequest(
  deps: BridgeDeps,
  localProxy: LocalPortProxy,
  ws: ServerWebSocket<Conn>,
  req: Request,
): Promise<unknown> {
  const a = req.args
  const conn = ws.data
  if (DESTRUCTIVE_CORE[req.op]) logDestructive({ log: deps.log, who: conn.who }, req)
  if (req.op.startsWith("term.")) {
    const res = await handleTermOp(deps, ws, req)
    if (res !== UNHANDLED) return res
  }
  const taskRes = await handleTaskAndDiffOp(deps, ws, req)
  if (taskRes !== UNHANDLED) return taskRes
  switch (req.op) {
    case "hello": {
      const ua = optStr(a, "userAgent")
      deps.phones?.seen(conn.credential, ua)
      if (conn.peer.surface === "web" && conn.peer.local && (a.nativeBrowser === true || isDesktopUserAgent(ua))) {
        conn.nativeBrowser = true
      }
      if (a.spaces === true) conn.space?.draws()
      if (a.pieces === true) conn.takesPieces = true
      return {
        protocol: BRIDGE_PROTOCOL_VERSION,
        apiVersion: ROVE_API_VERSION,
        roveVersion: deps.roveVersion,
        host: osHostname(),
        name: await warmComputerName(),
        peer: conn.peer,
        localProxy: true,
        lan: true,
        ...(localProxy.far ? { farPorts: true } : {}),
        inputOnce: true,
        attachments: { resume: true, sha256: true },
        relayPreviews: deps.tokenInQuery === true && localProxy.relayPreviews.offered(),
        ...(deps.relayOrigin ? { relay: deps.relayOrigin() } : {}),
      }
    }
    case "browser.proxyGrant":
      return localProxy.openFor(conn.credential, placeAsked(localProxy.far, a), {
        origin: conn.pageOrigin,
        own: a.own === true,
        relayed: deps.tokenInQuery === true,
        closed: conn.closed.signal,
      })
    case "browser.previewProof":
      return localProxy.relayPreviews.prove(placeAsked(localProxy.far, a), str(a, "nonce"))
    case "browser.portState":
      return localProxy.far?.watch(placeAsked(localProxy.far, a), optStr(a, "seen"), conn.closed.signal)
    case "browser.ports": {
      const taskId = str(a, "taskId")
      const far = localProxy.far?.pages(taskId)
      if (!far) return handleAreaOp(deps, ws, req)
      return { ports: far.reachable ? await pagePorts(deps.api, taskId, far.probe, far.seen) : [] }
    }
    case "media.open": {
      const [taskId, path] = [str(a, "taskId"), str(a, "path")]
      const file = await localProxy.media.open(
        conn.credential,
        taskId,
        path,
        (offset, length) =>
          deps.api.verb("worktree-file-part", [
            `--task-id=${taskId}`,
            `--path=${path}`,
            `--offset=${offset}`,
            `--length=${length}`,
          ]),
        async () => {
          const here = deps.api.machineOf?.(taskId) === undefined && deps.api.localTask?.(taskId)?.worktreePath
          return here && !isRemoteWorkspace(here) ? openFileHere(here, path) : null
        },
      )
      return { ...file, ...deps.mediaBudget?.of(file.size) }
    }
    case "api.invoke":
      return handleApiInvoke(deps, conn, a)
    case "auth.status":
    case "auth.setMode":
      return authOp(deps.signIn, req.op, a, conn.credential)
    case "phone.pair":
    case "pairing.pending":
    case "pairing.decide":
      return pairingOp(deps, req.op, a, conn.credential)
    case "phone.list":
      return { phones: deps.phones?.list() ?? [], pushed: !deps.relayHolder?.() }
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
      deps.push?.setVisible(conn.viewer, typeof a.attended === "boolean" ? a.attended : taskId !== null)
      deps.rowStatus?.setViewing(
        conn.viewer,
        taskId,
        tabId,
        viewingFields(a, conn.peer, { localProxy: true, ...(conn.nativeBrowser ? { nativeBrowser: true } : {}) }),
      )
      return {}
    }
    case "owner.active":
      return deps.api.rpc("owner.active", {})
    case "guest.share":
    case "guest.stop":
    case "guest.list":
      return guestOp(deps.guests, req.op, a)
    case "participant.invite":
    case "participant.end":
    case "participant.list":
      return participantOp(deps.participants, req.op, a)
    case "transcript.subscribe":
    case "transcript.unsubscribe":
    case "live.subscribe":
    case "live.unsubscribe":
      return subscription(deps, ws, req.op, a)
    case "widgets.subscribe":
    case "widgets.unsubscribe":
    case "widgets.allow":
    case "widgets.stop":
    case "widgets.refresh":
      return widgetOp(deps, ws, req.op, a)
    default:
      if (req.op === "file.part" && deps.mediaBudget)
        return deps.mediaBudget.spend(() => handleAreaOp(deps, ws, req) as Promise<{ mime: string; base64: string }>)
      return handleAreaOp(deps, ws, req)
  }
}
