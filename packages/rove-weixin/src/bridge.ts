import { randomUUID } from "node:crypto"
import { setTimeout as delay } from "node:timers/promises"
import { BOT_TAB, noBotNotice } from "@sma1lboy/rove-core/connectors/bot-entry.ts"
import type { MessageVia } from "@sma1lboy/rove-core/types/engine.ts"
import { REPLY_HINT, type RoveOps, formatAgentBlocked, handleInbound as routeInbound } from "./commands.ts"
import {
  type FetchFn,
  ILINK_BASE_URL,
  IlinkClient,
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
const SEEN_CAP = 256

export interface WeixinBridgeDeps {
  readonly store: WeixinStore
  readonly ops: RoveOps
  readonly log: (event: string, message: string) => void
  readonly fetch?: FetchFn
  readonly onUnbound?: () => void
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

function redact(id: string): string {
  return id.length > 8 ? `${id.slice(0, 8)}…` : id
}

export function startWeixinBridge(deps: WeixinBridgeDeps): WeixinBridge {
  const now = deps.now ?? Date.now
  const pollTimeoutMs = deps.pollTimeoutMs ?? LONG_POLL_TIMEOUT_MS
  let stopped = false
  const pollAbort = new AbortController()
  let account: WeixinAccount | null = deps.store.readAccount()
  let client: IlinkClient | null = null
  let state: WeixinRuntimeState | null = null
  const seen = new Set<string>()
  const routineTracker = new RoutineTracker()
  let warned = false
  const warnUnbound = (): void => {
    if (warned) return
    warned = true
    void deps.ops.notify(noBotNotice("WeChat")).catch(() => {})
  }

  const sleep = (ms: number) => delay(ms, undefined, { ref: false, signal: pollAbort.signal }).catch(() => {})

  async function pause(ms: number): Promise<void> {
    const before = account?.token
    const until = now() + ms
    while (!stopped && now() < until) {
      await sleep(Math.min(ACCOUNT_RECHECK_MS, until - now()))
      if (deps.store.readAccount()?.token !== before) return
    }
  }

  function saveState(next: WeixinRuntimeState): void {
    state = next
    deps.store.writeState(next)
  }

  function refreshAccount(): boolean {
    const next = deps.store.readAccount()
    if (!next) {
      const wasBound = account !== null
      account = null
      client = null
      state = null
      if (wasBound) {
        deps.log("weixin", "unbound — stopped polling")
        deps.onUnbound?.()
      }
      return false
    }
    if (!client || !account || next.token !== account.token || next.accountId !== account.accountId) {
      client = new IlinkClient(next.baseUrl || ILINK_BASE_URL, next.token, deps.fetch)
      state = deps.store.readState(next.accountId)
      deps.log("weixin", `bound to ${redact(next.accountId)} — polling`)
    }
    account = next
    return true
  }

  function recordUndelivered(to: string, reason: string, text: string): void {
    deps.store.appendUndelivered({ at: new Date(now()).toISOString(), to, reason, text })
    deps.log("weixin", `push to ${redact(to)} not delivered: ${reason}`)
  }

  const typing = new Map<string, TypingHandle>()
  function showTyping(to: string, taskId: string, tab: string | undefined, sentAt: number): void {
    if (stopped || !client || !state) return
    typing.get(to)?.stop()
    const ilink = client
    const contextToken = state.peers[to]?.contextToken ?? null
    let ticket: Promise<string> | null = null
    const handle = startTyping(
      {
        send: async (on) => {
          ticket ??= ilink.typingTicket(to, contextToken)
          const t = await ticket
          if (t) await ilink.sendTyping(to, t, on)
        },
        isRunning: () => deps.ops.taskRunning(taskId),
        ...(deps.ops.agentStatus ? { status: () => deps.ops.agentStatus!(taskId, tab) } : {}),
        hasReplied: () => deps.store.lastOutboundAt(account?.ownerUserId || to) >= sentAt,
        sentAt,
        onBlocked: async (blocked) => {
          const notice = formatAgentBlocked(blocked)
          if (!notice) return
          deps.log("weixin", `agent blocked for ${redact(to)} (${blocked.state})`)
          await deliver(to, notice)
        },
        sleep,
        now,
        log: (message) => deps.log("weixin", message),
      },
      deps.typingTimings,
    )
    typing.set(to, handle)
    void handle.done.finally(() => {
      if (typing.get(to) === handle) typing.delete(to)
    })
  }

  async function deliver(to: string, text: string): Promise<boolean> {
    if (!client || !state) return false
    const result = await sendBubbles(client, to, text, state.peers[to]?.contextToken ?? null, sleep)
    if (!result.ok) recordUndelivered(to, result.reason, result.rest)
    return result.ok
  }

  async function handleInbound(message: IlinkMessage): Promise<void> {
    const live = deps.store.readAccount()
    if (live && account && live.token === account.token && live.accountId === account.accountId) account = live
    if (!account || !state) return
    const from = message.from_user_id?.trim() ?? ""
    if (!from || from === account.accountId || !isDirectUserMessage(message)) return
    const id = message.message_id === undefined ? "" : String(message.message_id)
    if (id) {
      if (seen.has(id)) return
      seen.add(id)
      if (seen.size > SEEN_CAP) seen.delete(seen.values().next().value ?? "")
    }
    if (!isAllowedSender(account, from)) {
      deps.log("weixin", `dropped a message from unlisted sender ${redact(from)}`)
      saveState({
        ...state,
        rejected: [{ userId: from, at: now() }, ...state.rejected.filter((r) => r.userId !== from)],
      })
      return
    }
    const peer = state.peers[from]
    saveState({
      ...state,
      peers: {
        ...state.peers,
        [from]: { contextToken: message.context_token || peer?.contextToken, lastInboundAt: now() },
      },
    })
    const text = messageText(message)
    const stem = `weixin-${new Date(now()).toISOString().slice(0, 10)}-${(id || randomUUID()).replace(/[^\w-]/g, "_")}`
    const media = await saveInboundMedia(message, deps.store.inboxDir, stem, deps.fetch ?? fetch)
    for (const miss of media.failed) deps.log("weixin", `${miss.kind} from ${redact(from)} not saved: ${miss.reason}`)
    const body = [text, ...media.saved.map((m) => `[${m.kind}: ${m.path}]`)].filter(Boolean).join("\n")
    const missed = media.failed.map((miss) => `Could not download your ${miss.kind} (${miss.reason}); send it again.`)
    const sentAt = now()
    const owner = from === account.ownerUserId
    const sender = owner ? undefined : from
    const result = body
      ? await routeInbound(body, deps.ops, account.bot, sender)
      : {
          reply:
            missed.length > 0 ? "" : "Could not read this message (a voice note without a transcript?). Send /help.",
        }
    const kind = body.trim().startsWith("/") ? "command" : "agent"
    if (result.unbound) warnUnbound()
    else if (result.agentTaskId) warned = false
    const outcome = result.unbound
      ? "not connected to a bot, told the sender"
      : result.agentTaskId
        ? `routed to ${result.agentTaskId}${result.agentTab ? `:${result.agentTab}` : ""}`
        : result.reply
          ? "replied"
          : "empty"
    deps.log("weixin", `inbound from ${redact(from)} (${kind}): ${outcome}`)
    if (result.prompt) {
      const images = media.saved.filter((m) => m.kind === "image").map((m) => m.path)
      const files = media.saved.filter((m) => m.kind !== "image").map((m) => m.path)
      const said = (result.said ?? "")
        .split("\n")
        .filter((line) => !media.saved.some((m) => line === `[${m.kind}: ${m.path}]`))
        .join("\n")
      try {
        deps.record?.(result.prompt, {
          connector: "weixin",
          owner,
          ...(sender ? { sender } : {}),
          text: said,
          ...(images.length > 0 ? { images } : {}),
          ...(files.length > 0 ? { files } : {}),
        })
      } catch (err) {
        deps.log("weixin", `source not recorded: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    const reply = [...missed, result.reply].filter(Boolean).join("\n")
    if (reply) await deliver(from, reply)
    if (result.agentTaskId) showTyping(from, result.agentTaskId, result.agentTab, sentAt)
  }

  async function pollLoop(): Promise<void> {
    let failures = 0
    while (!stopped) {
      if (!refreshAccount() || !client || !state) {
        await pause(ACCOUNT_RECHECK_MS)
        continue
      }
      let resp: UpdatesResponse
      try {
        resp = await client.getUpdates(state.syncBuf, pollTimeoutMs, pollAbort.signal)
      } catch (err) {
        if (stopped) return
        failures++
        deps.log("weixin", `getupdates failed (${failures}): ${err instanceof Error ? err.message : String(err)}`)
        await pause(failures >= MAX_CONSECUTIVE_FAILURES ? BACKOFF_MS : RETRY_MS)
        if (failures >= MAX_CONSECUTIVE_FAILURES) failures = 0
        continue
      }
      if (stopped) return
      const outcome = classifyIlink(resp)
      if (outcome === "session-expired") {
        deps.log("weixin", "binding expired — run `rove weixin login` again; pausing 10m")
        await pause(EXPIRED_PAUSE_MS)
        continue
      }
      if (outcome !== "ok") {
        failures++
        deps.log("weixin", `getupdates refused: ${describeIlink(resp)}`)
        await pause(failures >= MAX_CONSECUTIVE_FAILURES ? BACKOFF_MS : RETRY_MS)
        if (failures >= MAX_CONSECUTIVE_FAILURES) failures = 0
        continue
      }
      failures = 0
      for (const message of resp.msgs ?? []) {
        if (stopped) return
        try {
          await handleInbound(message)
        } catch (err) {
          deps.log("weixin", `inbound failed: ${err instanceof Error ? err.message : String(err)}`)
        }
      }
      if (stopped) return
      if (state && resp.get_updates_buf && resp.get_updates_buf !== state.syncBuf)
        saveState({ ...state, syncBuf: resp.get_updates_buf })
    }
  }

  async function handToBot(text: string): Promise<void> {
    const taskId = await deps.ops.botSession(deps.store.readAccount()?.bot)
    if (!taskId) return deps.log("weixin", "routine report not handed on: no bot is connected")
    await deps.ops.send(taskId, BOT_TAB, `${text}\n\n${REPLY_HINT("rove")}`)
  }

  let notifying = false
  async function notifyTick(): Promise<void> {
    if (notifying || stopped || !account) return
    notifying = true
    try {
      const runs = routineTracker.observe(await deps.ops.notifyingRoutineRuns())
      for (const text of renderRoutineRuns(runs)) await handToBot(text)
    } catch (err) {
      deps.log("weixin", `routine hand-off failed: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      notifying = false
    }
  }

  void pollLoop().catch((err) =>
    deps.log("weixin", `poll loop died: ${err instanceof Error ? err.message : String(err)}`),
  )
  const notifyTimer = setInterval(() => void notifyTick(), deps.notifyTickMs ?? DEFAULT_NOTIFY_TICK_MS)
  notifyTimer.unref?.()
  void notifyTick()

  return {
    isBound: () => account !== null,
    stop: () => {
      stopped = true
      pollAbort.abort()
      for (const handle of typing.values()) handle.stop()
      clearInterval(notifyTimer)
    },
  }
}
