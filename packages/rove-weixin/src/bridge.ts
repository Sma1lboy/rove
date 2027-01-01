import { randomUUID } from "node:crypto"
import { setTimeout as delay } from "node:timers/promises"
import { BOT_TAB, noBotNotice } from "@sma1lboy/rove-core/connectors/bot-entry.ts"
import { type ConnectorHealthTracker, NO_HEALTH_TRACKER } from "@sma1lboy/rove-core/connectors/health.ts"
import type { MessageVia } from "@sma1lboy/rove-core/types/engine.ts"
import { mayHaveLanded } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { REPLY_HINT, type RoveOps, formatAgentBlocked, handleInbound as routeInbound } from "./commands.ts"
import {
  type FetchFn,
  ILINK_BASE_URL,
  IlinkClient,
  IlinkHttpError,
  type IlinkMessage,
  LONG_POLL_TIMEOUT_MS,
  type UpdatesResponse,
  classifyIlink,
  describeIlink,
  isDirectUserMessage,
  messageText,
} from "./ilink.ts"
import { saveInboundMedia } from "./media.ts"
import { RoutineTracker, renderRoutineRuns } from "./routines.ts"
import { sendBubbles } from "./send.ts"
import { type WeixinAccount, type WeixinRuntimeState, type WeixinStore, isAllowedSender } from "./store.ts"
import { type TypingHandle, type TypingTimings, startTyping } from "./typing.ts"

export const REPLY_WINDOW_MS = 24 * 60 * 60 * 1000
const ACCOUNT_RECHECK_MS = 5_000
const RETRY_MS = 2_000
const BACKOFF_MS = 30_000
const MAX_CONSECUTIVE_FAILURES = 3
const EXPIRED_PAUSE_MS = 10 * 60 * 1000
const DEFAULT_NOTIFY_TICK_MS = 20_000
const MAX_HANDOFF_WAIT_MS = 10 * 60_000
const SEEN_CAP = 256

export interface WeixinBridgeDeps {
  readonly store: WeixinStore
  readonly ops: RoveOps
  readonly log: (event: string, message: string) => void
  readonly fetch?: FetchFn
  readonly onUnbound?: () => void
  readonly health?: ConnectorHealthTracker
  readonly notifyTickMs?: number
  readonly pollTimeoutMs?: number
  readonly typingTimings?: TypingTimings
  readonly now?: () => number
  readonly record?: (prompt: string, via: MessageVia) => void
}

export interface WeixinBridge {
  isBound(): boolean
  stop(): void
}

interface BridgeState {
  readonly deps: WeixinBridgeDeps
  readonly health: ConnectorHealthTracker
  readonly now: () => number
  readonly pollTimeoutMs: number
  readonly pollAbort: AbortController
  readonly seen: Set<string>
  readonly routineTracker: RoutineTracker
  readonly reports: string[]
  reportTries: number
  reportsWaitUntil: number
  readonly typing: Map<string, TypingHandle>
  stopped: boolean
  account: WeixinAccount | null
  client: IlinkClient | null
  state: WeixinRuntimeState | null
  warned: boolean
  notifying: boolean
}

function redact(id: string): string {
  return id.length > 8 ? `${id.slice(0, 8)}…` : id
}

function sleep(s: BridgeState, ms: number): Promise<void> {
  return delay(ms, undefined, { ref: false, signal: s.pollAbort.signal }).catch(() => {})
}

async function pause(s: BridgeState, ms: number): Promise<void> {
  const before = s.account?.token
  const until = s.now() + ms
  while (!s.stopped && s.now() < until) {
    await sleep(s, Math.min(ACCOUNT_RECHECK_MS, until - s.now()))
    if (s.deps.store.readAccount()?.token !== before) return
  }
}

function saveState(s: BridgeState, next: WeixinRuntimeState): void {
  s.state = next
  s.deps.store.writeState(next)
}

function refreshAccount(s: BridgeState): boolean {
  const next = s.deps.store.readAccount()
  if (!next) {
    const wasBound = s.account !== null
    s.account = null
    s.client = null
    s.state = null
    s.health.clear()
    if (wasBound) {
      s.deps.log("weixin", "unbound — stopped polling")
      s.deps.onUnbound?.()
    }
    return false
  }
  if (!s.client || !s.account || next.token !== s.account.token || next.accountId !== s.account.accountId) {
    s.client = new IlinkClient(next.baseUrl || ILINK_BASE_URL, next.token, s.deps.fetch)
    s.state = s.deps.store.readState(next.accountId)
    for (const id of s.state.seen) s.seen.add(id)
    s.health.clear()
    s.health.starting()
    s.deps.log("weixin", `bound to ${redact(next.accountId)} — polling`)
  }
  s.account = next
  return true
}

function recordUndelivered(s: BridgeState, to: string, reason: string, text: string): void {
  s.deps.store.appendUndelivered({ at: new Date(s.now()).toISOString(), to, reason, text })
  s.deps.log("weixin", `push to ${redact(to)} not delivered: ${reason}`)
}

async function deliver(s: BridgeState, to: string, text: string): Promise<boolean> {
  if (!s.client || !s.state) return false
  const result = await sendBubbles(s.client, to, text, s.state.peers[to]?.contextToken ?? null, (ms) => sleep(s, ms))
  if (!result.ok) recordUndelivered(s, to, result.reason, result.rest)
  return result.ok
}

function showTyping(s: BridgeState, to: string, taskId: string, tab: string | undefined, sentAt: number): void {
  if (s.stopped || !s.client || !s.state) return
  s.typing.get(to)?.stop()
  const ilink = s.client
  const contextToken = s.state.peers[to]?.contextToken ?? null
  let ticket: Promise<string> | null = null
  const handle = startTyping(
    {
      send: async (on) => {
        ticket ??= ilink.typingTicket(to, contextToken)
        const t = await ticket
        if (t) await ilink.sendTyping(to, t, on)
      },
      isRunning: () => s.deps.ops.taskRunning(taskId),
      ...(s.deps.ops.agentStatus ? { status: () => s.deps.ops.agentStatus!(taskId, tab) } : {}),
      hasReplied: () => s.deps.store.lastOutboundAt(s.account?.ownerUserId || to) >= sentAt,
      sentAt,
      onBlocked: async (blocked) => {
        const notice = formatAgentBlocked(blocked, to === s.account?.ownerUserId)
        if (!notice) return
        s.deps.log("weixin", `agent blocked for ${redact(to)} (${blocked.state})`)
        await deliver(s, to, notice)
      },
      sleep: (ms) => sleep(s, ms),
      now: s.now,
      log: (message) => s.deps.log("weixin", message),
    },
    s.deps.typingTimings,
  )
  s.typing.set(to, handle)
  void handle.done.finally(() => {
    if (s.typing.get(to) === handle) s.typing.delete(to)
  })
}

function stillBound(s: BridgeState): boolean {
  const live = s.deps.store.readAccount()
  if (!live || live.token !== s.account?.token || live.accountId !== s.account.accountId) return false
  s.account = live
  return true
}

async function handleInbound(s: BridgeState, message: IlinkMessage): Promise<void> {
  if (!s.account || !s.state) return
  const from = message.from_user_id?.trim() ?? ""
  if (!from || from === s.account.accountId || !isDirectUserMessage(message)) return
  const id = message.message_id === undefined ? "" : String(message.message_id)
  if (id) {
    if (s.seen.has(id)) return
    s.seen.add(id)
    if (s.seen.size > SEEN_CAP) s.seen.delete(s.seen.values().next().value ?? "")
  }
  if (!isAllowedSender(s.account, from)) {
    s.deps.log("weixin", `dropped a message from unlisted sender ${redact(from)}`)
    saveState(s, {
      ...s.state,
      rejected: [{ userId: from, at: s.now() }, ...s.state.rejected.filter((r) => r.userId !== from)],
    })
    return
  }
  const peer = s.state.peers[from]
  saveState(s, {
    ...s.state,
    peers: {
      ...s.state.peers,
      [from]: { contextToken: message.context_token || peer?.contextToken, lastInboundAt: s.now() },
    },
  })
  const text = messageText(message)
  const stem = `weixin-${new Date(s.now()).toISOString().slice(0, 10)}-${(id || randomUUID()).replace(/[^\w-]/g, "_")}`
  const media = await saveInboundMedia(message, s.deps.store.inboxDir, stem, s.deps.fetch ?? fetch)
  if (!stillBound(s)) return
  for (const miss of media.failed) s.deps.log("weixin", `${miss.kind} from ${redact(from)} not saved: ${miss.reason}`)
  const body = [text, ...media.saved.map((m) => `[${m.kind}: ${m.path}]`)].filter(Boolean).join("\n")
  const owner = from === s.account.ownerUserId
  const missed = media.failed.map(
    (miss) => `Could not download your ${miss.kind}${owner ? ` (${miss.reason})` : ""}; send it again.`,
  )
  const sentAt = s.now()
  const sender = owner ? undefined : from
  const result = body
    ? await routeInbound(body, s.deps.ops, s.account.bot, sender)
    : {
        reply:
          missed.length > 0
            ? ""
            : `Could not read this message (a voice note without a transcript?).${owner ? " Send /help." : ""}`,
      }
  const kind = body.trim().startsWith("/") ? "command" : "agent"
  if (result.unbound) {
    if (!s.warned) {
      s.warned = true
      void s.deps.ops.notify(noBotNotice("WeChat")).catch(() => {})
    }
  } else if (result.agentTaskId) {
    s.warned = false
  }
  const outcome = result.unbound
    ? "not connected to a bot, told the sender"
    : result.agentTaskId
      ? `routed to ${result.agentTaskId}${result.agentTab ? `:${result.agentTab}` : ""}`
      : result.reply
        ? "replied"
        : "empty"
  s.deps.log("weixin", `inbound from ${redact(from)} (${kind}): ${outcome}`)
  if (result.prompt) {
    const images = media.saved.filter((m) => m.kind === "image").map((m) => m.path)
    const files = media.saved.filter((m) => m.kind !== "image").map((m) => m.path)
    const said = (result.said ?? "")
      .split("\n")
      .filter((line) => !media.saved.some((m) => line === `[${m.kind}: ${m.path}]`))
      .join("\n")
    try {
      s.deps.record?.(result.prompt, {
        connector: "weixin",
        owner,
        ...(sender ? { sender } : {}),
        text: said,
        ...(images.length > 0 ? { images } : {}),
        ...(files.length > 0 ? { files } : {}),
      })
    } catch (err) {
      s.deps.log("weixin", `source not recorded: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  const reply = [...missed, result.reply].filter(Boolean).join("\n")
  if (reply) await deliver(s, from, reply)
  if (result.agentTaskId) showTyping(s, from, result.agentTaskId, result.agentTab, sentAt)
}

async function pollLoop(s: BridgeState): Promise<void> {
  let failures = 0
  while (!s.stopped) {
    if (!refreshAccount(s) || !s.client || !s.state) {
      await pause(s, ACCOUNT_RECHECK_MS)
      continue
    }
    let resp: UpdatesResponse
    try {
      resp = await s.client.getUpdates(s.state.syncBuf, s.pollTimeoutMs, s.pollAbort.signal)
    } catch (err) {
      if (s.stopped) return
      failures++
      s.health.failed(err instanceof IlinkHttpError ? "refused" : "network")
      s.deps.log("weixin", `getupdates failed (${failures}): ${err instanceof Error ? err.message : String(err)}`)
      await pause(s, failures >= MAX_CONSECUTIVE_FAILURES ? BACKOFF_MS : RETRY_MS)
      if (failures >= MAX_CONSECUTIVE_FAILURES) failures = 0
      continue
    }
    if (s.stopped) return
    const outcome = classifyIlink(resp)
    if (outcome === "session-expired") {
      s.health.failed("signedOut", 0)
      s.deps.log("weixin", "binding expired — run `rove weixin login` again; pausing 10m")
      await pause(s, EXPIRED_PAUSE_MS)
      continue
    }
    if (outcome !== "ok") {
      failures++
      s.health.failed("refused")
      s.deps.log("weixin", `getupdates refused: ${describeIlink(resp)}`)
      await pause(s, failures >= MAX_CONSECUTIVE_FAILURES ? BACKOFF_MS : RETRY_MS)
      if (failures >= MAX_CONSECUTIVE_FAILURES) failures = 0
      continue
    }
    failures = 0
    s.health.receiving()
    for (const message of resp.msgs ?? []) {
      if (s.stopped) return
      if (!stillBound(s)) break
      try {
        await handleInbound(s, message)
      } catch (err) {
        s.deps.log("weixin", `inbound failed: ${err instanceof Error ? err.message : String(err)}`)
      }
      if (s.state && stillBound(s)) saveState(s, { ...s.state, seen: [...s.seen] })
    }
    if (!stillBound(s)) continue
    if (s.state && resp.get_updates_buf && resp.get_updates_buf !== s.state.syncBuf)
      saveState(s, { ...s.state, syncBuf: resp.get_updates_buf })
  }
}

async function handOnReports(s: BridgeState): Promise<void> {
  for (let text = s.reports[0]; text !== undefined && !s.stopped; text = s.reports[0]) {
    try {
      const taskId = await s.deps.ops.botSession(s.deps.store.readAccount()?.bot)
      if (taskId) await s.deps.ops.send(taskId, BOT_TAB, `${text}\n\n${REPLY_HINT("rove")}`)
      else s.deps.log("weixin", "routine report not handed on: no bot is connected")
    } catch (err) {
      if (!mayHaveLanded(err)) {
        const tick = s.deps.notifyTickMs ?? DEFAULT_NOTIFY_TICK_MS
        s.reportsWaitUntil = s.now() + Math.min(tick * 2 ** s.reportTries++, MAX_HANDOFF_WAIT_MS)
        throw err
      }
      s.deps.log("weixin", "routine report may not have arrived: the bot did not confirm it")
    }
    s.reports.shift()
    s.reportTries = 0
  }
}

async function notifyTick(s: BridgeState): Promise<void> {
  if (s.notifying || s.stopped || !s.account) return
  s.notifying = true
  try {
    s.reports.push(...renderRoutineRuns(s.routineTracker.observe(await s.deps.ops.notifyingRoutineRuns())))
    if (s.now() >= s.reportsWaitUntil) await handOnReports(s)
  } catch (err) {
    s.deps.log("weixin", `routine hand-off failed: ${err instanceof Error ? err.message : String(err)}`)
  } finally {
    s.notifying = false
  }
}

export function startWeixinBridge(deps: WeixinBridgeDeps): WeixinBridge {
  const s: BridgeState = {
    deps,
    health: deps.health ?? NO_HEALTH_TRACKER,
    now: deps.now ?? Date.now,
    pollTimeoutMs: deps.pollTimeoutMs ?? LONG_POLL_TIMEOUT_MS,
    pollAbort: new AbortController(),
    seen: new Set(),
    routineTracker: new RoutineTracker(),
    reports: [],
    reportTries: 0,
    reportsWaitUntil: 0,
    typing: new Map(),
    stopped: false,
    account: deps.store.readAccount(),
    client: null,
    state: null,
    warned: false,
    notifying: false,
  }

  void pollLoop(s).catch((err) =>
    deps.log("weixin", `poll loop died: ${err instanceof Error ? err.message : String(err)}`),
  )
  const notifyTimer = setInterval(() => void notifyTick(s), deps.notifyTickMs ?? DEFAULT_NOTIFY_TICK_MS)
  notifyTimer.unref?.()
  void notifyTick(s)

  return {
    isBound: () => s.account !== null,
    stop: () => {
      s.stopped = true
      s.pollAbort.abort()
      for (const handle of s.typing.values()) handle.stop()
      clearInterval(notifyTimer)
    },
  }
}
