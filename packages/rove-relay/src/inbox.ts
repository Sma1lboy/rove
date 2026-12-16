export interface InboxEnv {
  INBOX_ROOM: DurableObjectNamespace
  INBOX_GUARD: DurableObjectNamespace
}

export const INBOX_MAX_BODY = 1024 * 1024
const FAIL_WINDOW_MS = 10 * 60_000
const FAIL_LIMIT = 20
const BAN_MS = 60 * 60_000
const ACK_TIMEOUT_MS = 15_000
const HOOK_ACK_TIMEOUT_MS = 9_000
const HOOK_HEADER_MAX = 256
const HOOK_HEADERS = {
  contentType: "content-type",
  event: "x-github-event",
  delivery: "x-github-delivery",
  signature: "x-hub-signature-256",
} as const
const AGENT_SILENCE_MS = 90_000
const DAILY_MESSAGES = 2000
const DAILY_BYTES = 32 * 1024 ** 2
const ACK_STATUSES = new Set([200, 202, 400, 401, 404, 409, 413, 415, 429, 503])
const ACK_TEXT: Record<number, string> = {
  200: "ok",
  202: "accepted",
  400: "bad request",
  404: "not found",
  409: "not now; retry later",
  415: "send application/json",
}
const HEARTBEAT = JSON.stringify({ t: "hb" })

const text = (body: string, status: number) => new Response(`${body}\n`, { status })
const NOT_FOUND = () => text("not found", 404)

function b64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  let s = ""
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return btoa(s)
}

async function idOfAgentKey(key: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)))
  return btoa(String.fromCharCode(...digest.subarray(0, 16)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "")
}

async function readCapped(request: Request, max: number): Promise<ArrayBuffer | null> {
  const reader = request.body?.getReader()
  if (!reader) return new ArrayBuffer(0)
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.byteLength
  }
  return out.buffer
}

function parseHook(raw: string | null): { k: string; h: Record<string, string> } | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as { k?: unknown; h?: unknown }
    return typeof v.k === "string" && v.h && typeof v.h === "object"
      ? { k: v.k, h: v.h as Record<string, string> }
      : null
  } catch {
    return null
  }
}

export async function inboxFetch(request: Request, env: InboxEnv): Promise<Response | null> {
  const url = new URL(request.url)
  if (url.pathname === "/inbox-agent") {
    const key = url.searchParams.get("key") ?? ""
    if (!/^[A-Za-z0-9_-]{43}$/.test(key)) return text("bad key", 400)
    const room = env.INBOX_ROOM.get(env.INBOX_ROOM.idFromName(await idOfAgentKey(key)))
    return room.fetch(request)
  }
  const hook = url.pathname.match(/^\/in\/([A-Za-z0-9_-]{1,64})\/h\/([A-Za-z0-9_-]{43})\/?$/)
  const m = hook ?? url.pathname.match(/^\/in\/([A-Za-z0-9_-]{1,64})\/?$/)
  if (!m) return null
  if (request.method !== "POST") return new Response("POST only\n", { status: 405, headers: { allow: "POST" } })
  if (Number(request.headers.get("content-length") ?? 0) > INBOX_MAX_BODY) return text("too large", 413)
  const body = await readCapped(request, INBOX_MAX_BODY)
  if (!body) return text("too large", 413)
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const guard = env.INBOX_GUARD.get(env.INBOX_GUARD.idFromName(ip))
  const headers: Record<string, string> = { "x-inbox-id": m[1] as string }
  if (hook) {
    const h: Record<string, string> = {}
    for (const [name, header] of Object.entries(HOOK_HEADERS)) {
      const value = request.headers.get(header)
      if (value === null) continue
      if (value.length > HOOK_HEADER_MAX) return text("bad request", 400)
      h[name] = value
    }
    headers["x-hook"] = JSON.stringify({ k: hook[2], h })
  }
  return guard.fetch("https://inbox/deliver", { method: "POST", headers, body })
}

export class InboxGuard implements DurableObject {
  #state: DurableObjectState
  #env: InboxEnv

  constructor(state: DurableObjectState, env: InboxEnv) {
    this.#state = state
    this.#env = env
  }

  async fetch(request: Request): Promise<Response> {
    const now = Date.now()
    const banUntil = (await this.#state.storage.get<number>("banUntil")) ?? 0
    if (banUntil > now) return text("too many failed requests from this address; back off", 429)
    const id = request.headers.get("x-inbox-id") ?? ""
    const room = this.#env.INBOX_ROOM.get(this.#env.INBOX_ROOM.idFromName(id))
    const hook = request.headers.get("x-hook")
    const res = await room.fetch("https://inbox/deliver", {
      method: "POST",
      ...(hook ? { headers: { "x-hook": hook } } : {}),
      body: await request.arrayBuffer(),
    })
    if (res.status === 404 || res.status === 401) {
      const fails = ((await this.#state.storage.get<number[]>("fails")) ?? []).filter((t) => t > now - FAIL_WINDOW_MS)
      fails.push(now)
      if (fails.length >= FAIL_LIMIT) {
        await this.#state.storage.put("banUntil", now + BAN_MS)
        await this.#state.storage.put("fails", [])
      } else {
        await this.#state.storage.put("fails", fails)
      }
    }
    return res
  }
}

export class InboxRoom implements DurableObject {
  #state: DurableObjectState
  #pending = new Map<string, (status: number) => void>()

  constructor(state: DurableObjectState, _env: InboxEnv) {
    this.#state = state
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair(HEARTBEAT, HEARTBEAT))
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === "/inbox-agent") {
      if (request.headers.get("Upgrade") !== "websocket") return text("expected websocket", 426)
      for (const old of this.#state.getWebSockets("agent")) {
        try {
          old.close(4000, "Another bridge took over this inbox")
        } catch {}
      }
      const [client, server] = Object.values(new WebSocketPair())
      this.#state.acceptWebSocket(server, ["agent"])
      return new Response(null, { status: 101, webSocket: client })
    }
    if (url.pathname !== "/deliver") return NOT_FOUND()
    const body = await request.arrayBuffer()
    const agents = this.#state.getWebSockets("agent")
    const agent = agents[agents.length - 1]
    if (!agent || !this.#alive(agent)) return NOT_FOUND()
    const day = `day:${new Date().toISOString().slice(0, 10)}`
    const used = (await this.#state.storage.get<{ n: number; bytes: number }>(day)) ?? { n: 0, bytes: 0 }
    if (used.n >= DAILY_MESSAGES || used.bytes + body.byteLength > DAILY_BYTES)
      return text("this inbox used its relay budget for today", 429)
    const id = crypto.randomUUID()
    const hook = parseHook(request.headers.get("x-hook"))
    const acked = new Promise<number>((resolve) => {
      this.#pending.set(id, resolve)
      setTimeout(() => resolve(504), hook ? HOOK_ACK_TIMEOUT_MS : ACK_TIMEOUT_MS)
    })
    try {
      agent.send(
        JSON.stringify(hook ? { t: "hook", id, k: hook.k, h: hook.h, b: b64(body) } : { t: "msg", id, b: b64(body) }),
      )
    } catch {
      this.#pending.delete(id)
      return NOT_FOUND()
    }
    await this.#state.storage.put(day, { n: used.n + 1, bytes: used.bytes + body.byteLength })
    const status = await acked
    this.#pending.delete(id)
    if (status === 504) return text("the inbox did not answer in time; retry later", 504)
    return text(hook ? (ACK_TEXT[status] ?? "refused") : status === 202 ? "accepted" : "refused", status)
  }

  #alive(ws: WebSocket): boolean {
    const beat = this.#state.getWebSocketAutoResponseTimestamp(ws)
    return !beat || Date.now() - beat.getTime() < AGENT_SILENCE_MS
  }

  async webSocketMessage(_ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string") return
    let msg: { t?: unknown; id?: unknown; status?: unknown }
    try {
      msg = JSON.parse(message)
    } catch {
      return
    }
    if (msg.t !== "ack" || typeof msg.id !== "string") return
    const status = typeof msg.status === "number" && ACK_STATUSES.has(msg.status) ? msg.status : 502
    this.#pending.get(msg.id)?.(status)
  }

  async webSocketClose(): Promise<void> {}
}
