// Relay Inbox (docs/ROUTINES.md § Inbox): an outside agent POSTs an age-encrypted envelope to
// /in/<inbox-id>; the owner's bridge, connected out to /inbox-agent, decrypts it at home and
// answers with the HTTP status. The relay sees ciphertext and an id, never the token or text.
//
// - InboxRoom (one per inbox id): holds the bridge's socket, forwards a body, waits for its ack.
//   No queue: an inbox with no bridge online is 404, the same answer as an id that never existed.
// - InboxGuard (one per client IP): counts that IP's 404s and 401s; past FAIL_LIMIT in FAIL_WINDOW
//   the IP gets 429 on every inbox for BAN_MS. Abuse is bounded here, server side, only: the
//   client code is open source, so nothing tries to prove a sender is Rove.

export interface InboxEnv {
  INBOX_ROOM: DurableObjectNamespace
  INBOX_GUARD: DurableObjectNamespace
}

export const INBOX_MAX_BODY = 64 * 1024
const FAIL_WINDOW_MS = 10 * 60_000
const FAIL_LIMIT = 20
const BAN_MS = 60 * 60_000
const ACK_TIMEOUT_MS = 15_000
/** Per inbox per UTC day: a cost ceiling far above an agent posting summaries. */
const DAILY_MESSAGES = 2000
const DAILY_BYTES = 32 * 1024 ** 2
/** Statuses the bridge may answer with; anything else is a broken bridge. */
const ACK_STATUSES = new Set([202, 401, 409, 413, 429, 503])

const text = (body: string, status: number) => new Response(`${body}\n`, { status })
/** Byte-identical for an unknown id and an offline inbox, so a scanner learns nothing. */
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

/** `/in/<id>` and `/inbox-agent`; null for any other path. */
export async function inboxFetch(request: Request, env: InboxEnv): Promise<Response | null> {
  const url = new URL(request.url)
  if (url.pathname === "/inbox-agent") {
    // The id is derived from the key: only the machine holding the key can serve that inbox.
    const key = url.searchParams.get("key") ?? ""
    if (!/^[A-Za-z0-9_-]{43}$/.test(key)) return text("bad key", 400)
    const room = env.INBOX_ROOM.get(env.INBOX_ROOM.idFromName(await idOfAgentKey(key)))
    return room.fetch(request)
  }
  const m = url.pathname.match(/^\/in\/([A-Za-z0-9_-]{1,64})\/?$/)
  if (!m) return null
  if (request.method !== "POST") return new Response("POST only\n", { status: 405, headers: { allow: "POST" } })
  if (Number(request.headers.get("content-length") ?? 0) > INBOX_MAX_BODY) return text("too large", 413)
  const body = await request.arrayBuffer()
  if (body.byteLength > INBOX_MAX_BODY) return text("too large", 413)
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const guard = env.INBOX_GUARD.get(env.INBOX_GUARD.idFromName(ip))
  return guard.fetch("https://inbox/deliver", { method: "POST", headers: { "x-inbox-id": m[1] }, body })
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
    const res = await room.fetch("https://inbox/deliver", { method: "POST", body: await request.arrayBuffer() })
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
  // Acks resolve in-memory: the isolate stays up while the POST that waits on them is open.
  #pending = new Map<string, (status: number) => void>()

  constructor(state: DurableObjectState, _env: InboxEnv) {
    this.#state = state
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === "/inbox-agent") {
      if (request.headers.get("Upgrade") !== "websocket") return text("expected websocket", 426)
      // The newest bridge wins, as with the phone relay's agent.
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
    if (!agent) return NOT_FOUND()
    const day = `day:${new Date().toISOString().slice(0, 10)}`
    const used = (await this.#state.storage.get<{ n: number; bytes: number }>(day)) ?? { n: 0, bytes: 0 }
    if (used.n >= DAILY_MESSAGES || used.bytes + body.byteLength > DAILY_BYTES)
      return text("this inbox used its relay budget for today", 429)
    const id = crypto.randomUUID()
    const acked = new Promise<number>((resolve) => {
      this.#pending.set(id, resolve)
      setTimeout(() => resolve(504), ACK_TIMEOUT_MS)
    })
    try {
      agent.send(JSON.stringify({ t: "msg", id, b: b64(body) }))
    } catch {
      this.#pending.delete(id)
      return NOT_FOUND()
    }
    await this.#state.storage.put(day, { n: used.n + 1, bytes: used.bytes + body.byteLength })
    const status = await acked
    this.#pending.delete(id)
    if (status === 504) return text("the inbox did not answer in time; retry later", 504)
    return text(status === 202 ? "accepted" : "refused", status)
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
