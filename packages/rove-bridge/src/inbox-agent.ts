import { join } from "node:path"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { startFileWatchTrigger } from "@sma1lboy/rove-daemon/daemon/automations/file-watch-trigger.ts"
import { cachedListBots } from "./feeds/bot-cache.ts"
import type { BridgeApi } from "./ops/types.ts"
import { deliverHook } from "./transport/inbox-hook.ts"
import type { InboxChannelRow, TasksPayload } from "./transport/protocol.ts"

const CHECK_MS = 30_000
const MAX_BACKOFF_MS = 60_000
const HEARTBEAT_MS = 15_000
const HEARTBEAT = JSON.stringify({ t: "hb" })

interface Target {
  readonly server: string
  readonly agentKey: string
}

function agentSocketUrl(target: Target): string {
  const url = new URL("/inbox-agent", target.server)
  url.protocol = url.protocol === "http:" ? "ws:" : "wss:"
  url.searchParams.set("key", target.agentKey)
  return url.toString()
}

export function startInboxAgent(
  api: Pick<BridgeApi, "rpc">,
  log: (line: string) => void,
  heartbeatMs = HEARTBEAT_MS,
): () => void {
  let target: Target | null = null
  let socket: WebSocket | null = null
  let backoff = 1000
  let retry: ReturnType<typeof setTimeout> | null = null
  let stopped = false

  const connect = () => {
    if (!target || stopped) return
    const ws = new WebSocket(agentSocketUrl(target))
    socket = ws
    let echoedAt = 0
    const beat = setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN) return
      if (echoedAt && Date.now() - echoedAt > heartbeatMs * 1.5) {
        if (socket !== ws) return
        log("[rove-bridge] inbox: the relay stopped answering heartbeats, reconnecting")
        socket = null
        clearInterval(beat)
        ws.close()
        connect()
        return
      }
      ws.send(HEARTBEAT)
    }, heartbeatMs)
    ws.onopen = () => {
      backoff = 1000
      ws.send(HEARTBEAT)
    }
    ws.onmessage = (ev) => {
      let msg: { t?: unknown; id?: unknown; b?: unknown; k?: unknown; h?: unknown }
      try {
        msg = JSON.parse(String(ev.data))
      } catch {
        return
      }
      if (msg.t === "hb") echoedAt = Date.now()
      if (msg.t === "hook" && typeof msg.id === "string" && typeof msg.b === "string" && typeof msg.k === "string") {
        const id = msg.id
        const h = msg.h && typeof msg.h === "object" ? (msg.h as Record<string, string>) : {}
        void deliverHook(api, msg.k, h, msg.b, log).then((status) => ws.send(JSON.stringify({ t: "ack", id, status })))
        return
      }
      if (msg.t !== "msg" || typeof msg.id !== "string" || typeof msg.b !== "string") return
      const id = msg.id
      api.rpc<{ status: number; reason: string }>("inbox.deliver", { body: msg.b }).then(
        (res) => {
          if (res.status !== 202) log(`[rove-bridge] inbox: refused (${res.reason})`)
          ws.send(JSON.stringify({ t: "ack", id, status: res.status }))
        },
        (err: unknown) => {
          log(`[rove-bridge] inbox: daemon unavailable: ${err instanceof Error ? err.message : String(err)}`)
          ws.send(JSON.stringify({ t: "ack", id, status: 503 }))
        },
      )
    }
    ws.onclose = (ev) => {
      clearInterval(beat)
      if (socket !== ws || stopped || !target) return
      log(`[rove-bridge] inbox: relay socket closed (${ev.code}), reconnecting`)
      socket = null
      retry = setTimeout(connect, ev.code === 4000 ? MAX_BACKOFF_MS : backoff)
      backoff = Math.min(backoff * 2, MAX_BACKOFF_MS)
    }
  }

  const check = async () => {
    let next: Target | null = null
    try {
      const res = await api.rpc<{ server: string | null; agentKey?: string }>("inbox.agent")
      next = res.server && res.agentKey ? { server: res.server, agentKey: res.agentKey } : null
    } catch {
      return
    }
    if (next?.server === target?.server && next?.agentKey === target?.agentKey) return
    target = next
    if (retry) clearTimeout(retry)
    const old = socket
    socket = null
    old?.close()
    if (target) {
      log(`[rove-bridge] inbox: serving ${target.server}`)
      backoff = 1000
      connect()
    }
  }

  void check()
  const timer = setInterval(() => void check(), CHECK_MS)
  return () => {
    stopped = true
    clearInterval(timer)
    if (retry) clearTimeout(retry)
    socket?.close()
  }
}

const STAMP = / \d\d-\d\d \d\d:\d\d$/

const autoTitle = (title: string, renamed: { was: string; now: string }): string => {
  const stamp = STAMP.exec(title)?.[0]
  return stamp && title === `${renamed.was}${stamp}` ? `${renamed.now}${stamp}` : title
}

export function withInboxBotRows(
  ops: { tasks(): Promise<TasksPayload> },
  client: Pick<RoveDaemonClient, "request">,
  bridgeDir: string,
  changed: () => void,
): () => Promise<TasksPayload> {
  let stamp = 0
  let cache: {
    key: string
    rows: ReadonlySet<string>
    channels: readonly InboxChannelRow[]
    titles: Readonly<Record<string, { was: string; now: string }>>
  } | null = null
  startFileWatchTrigger({
    filePath: join(bridgeDir, "inbox.json"),
    debounceMs: 200,
    onTrigger: () => {
      stamp++
      changed()
    },
    onError: () => {},
  })
  return async () => {
    const payload = await ops.tasks()
    const inbox = payload.tasks.filter((row) => row.connector === "inbox").map((row) => row.id)
    const bots = cachedListBots().map((bot) => `${bot.id}:${bot.createdAt}:${bot.paused === true}`)
    const key = [stamp, inbox.join(","), bots.join(",")].join("|")
    if (cache?.key !== key) {
      const reply = await client
        .request<{
          rows: string[]
          channels?: InboxChannelRow[]
          titles?: Record<string, { was: string; now: string }>
        }>("inbox.botRows")
        .catch(() => null)
      cache = {
        key,
        rows: new Set(reply?.rows ?? []),
        channels: reply?.channels ?? cache?.channels ?? [],
        titles: reply?.titles ?? {},
      }
    }
    const { rows, channels, titles } = cache
    const withChannels = channels.length ? { ...payload, inboxChannels: channels } : payload
    return {
      ...withChannels,
      inboxStamp: stamp,
      tasks: payload.tasks.map((row) => {
        const renamed = row.connector === "inbox" ? titles[row.id] : undefined
        const next = renamed
          ? { ...row, title: autoTitle(row.title, renamed), label: autoTitle(row.label, renamed) }
          : row
        return rows.has(row.id) ? { ...next, inboxBot: true as const } : next
      }),
    }
  }
}
