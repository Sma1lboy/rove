/**
 * The bridge's end of the Relay Inbox: while the daemon has an inbox with tokens, keep one socket
 * open to the relay's `/inbox-agent`, hand each ciphertext to the daemon (`inbox.deliver`, which
 * decrypts and checks it) and send the relay its HTTP status. Sits beside the phone relay agent.
 */

import type { BridgeApi } from "./ops/types.ts"

/** How often the daemon is asked whether the inbox appeared, rotated or went away. */
const CHECK_MS = 30_000
const MAX_BACKOFF_MS = 60_000

interface Target {
  readonly server: string
  readonly agentKey: string
}

export function agentSocketUrl(target: Target): string {
  const url = new URL("/inbox-agent", target.server)
  url.protocol = url.protocol === "http:" ? "ws:" : "wss:"
  url.searchParams.set("key", target.agentKey)
  return url.toString()
}

export function startInboxAgent(api: Pick<BridgeApi, "rpc">, log: (line: string) => void): () => void {
  let target: Target | null = null
  let socket: WebSocket | null = null
  let backoff = 1000
  let retry: ReturnType<typeof setTimeout> | null = null
  let stopped = false

  const connect = () => {
    if (!target || stopped) return
    const ws = new WebSocket(agentSocketUrl(target))
    socket = ws
    ws.onopen = () => {
      backoff = 1000
    }
    ws.onmessage = (ev) => {
      let msg: { t?: unknown; id?: unknown; b?: unknown }
      try {
        msg = JSON.parse(String(ev.data))
      } catch {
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
      if (socket !== ws || stopped || !target) return
      socket = null
      // 4000: another bridge took the inbox over; let it keep it a while instead of a takeover fight.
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
      return // daemon restarting: keep what we have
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
