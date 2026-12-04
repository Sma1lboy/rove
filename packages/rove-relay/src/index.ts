import { type InboxEnv, inboxFetch } from "./inbox.ts"

export { InboxGuard, InboxRoom } from "./inbox.ts"

export interface Env extends InboxEnv {
  RELAY_ROOM: DurableObjectNamespace
  CONNECTS?: { limit(opts: { key: string }): Promise<{ success: boolean }> }
}

const MAX_PHONES = 8
const DAILY_BYTES = 2 * 1024 ** 3
const PERSIST_EVERY = 8 * 1024 ** 2

const encoder = new TextEncoder()

async function sha256Hex(s: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(s))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("")
}

function b64ToArrayBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out.buffer
}

function abToB64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  let s = ""
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return btoa(s)
}

const NO_AGENT_TIMEOUT_MS = 60_000
const EARLY = (pid: string) => `early:${pid}`
const EARLY_MAX_FRAMES = 256
const EARLY_MAX_BYTES = 64 * 1024

interface AgentAtt {
  role: "agent"
  reg: boolean
}
interface PhoneAtt {
  role: "phone"
  id: string | null
  pid: string
  deadline: number | null
  ip?: string
  place?: string
}

function whereOf(request: Request): { ip?: string; place?: string } {
  const ip = request.headers.get("CF-Connecting-IP")
  const cf = (request as { cf?: { city?: unknown; country?: unknown } }).cf
  const place = [cf?.city, cf?.country].filter((part) => typeof part === "string" && part).join(", ")
  return { ...(ip ? { ip } : {}), ...(place ? { place } : {}) }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const limited =
      url.pathname === "/agent" ||
      url.pathname === "/peers" ||
      url.pathname === "/inbox-agent" ||
      url.pathname.startsWith("/c/")
    if (env.CONNECTS && limited) {
      const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
      if (!(await env.CONNECTS.limit({ key: ip })).success) return new Response("too many connections", { status: 429 })
    }

    if (url.pathname === "/agent" || url.pathname === "/peers") {
      const th = url.searchParams.get("th") ?? ""
      if (!/^[0-9a-f]{64}$/.test(th)) return new Response("bad token hash", { status: 400 })
      const stub = env.RELAY_ROOM.get(env.RELAY_ROOM.idFromName(th))
      return stub.fetch(request)
    }

    const m = url.pathname.match(/^\/c\/([A-Za-z0-9_-]{16,64})\/__alma_e2e__\/?$/)
    if (m) {
      const th = await sha256Hex(m[1])
      const stub = env.RELAY_ROOM.get(env.RELAY_ROOM.idFromName(th))
      return stub.fetch(request)
    }

    return (await inboxFetch(request, env)) ?? new Response("not found", { status: 404 })
  },
}

export class RelayRoom implements DurableObject {
  #state: DurableObjectState
  #phones = new Map<string, WebSocket>()
  #day = ""
  #bytes = 0
  #saved = 0

  constructor(state: DurableObjectState, _env: Env) {
    this.#state = state
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === "/peers") {
      const peers = this.#state.getWebSockets("phone").map((ws) => {
        const { ip, place } = (ws.deserializeAttachment() as PhoneAtt | undefined) ?? {}
        return { ip, place }
      })
      return Response.json({ peers }, { headers: { "Cache-Control": "no-store" } })
    }
    if (request.headers.get("Upgrade") !== "websocket") return new Response("expected websocket", { status: 426 })
    if (await this.#overBudget()) return new Response("this pairing used its relay budget for today", { status: 429 })
    if (url.pathname.startsWith("/c/") && this.#state.getWebSockets("phone").length >= MAX_PHONES)
      return new Response("too many browsers on this pairing", { status: 429 })
    const [client, server] = Object.values(new WebSocketPair())
    if (url.pathname === "/agent") {
      server.serializeAttachment({ role: "agent", reg: false } as AgentAtt)
      this.#state.acceptWebSocket(server, ["agent"])
    } else if (url.pathname.startsWith("/c/")) {
      const agent = this.#agentSocket()
      const att: PhoneAtt = agent
        ? { role: "phone", id: crypto.randomUUID(), pid: crypto.randomUUID(), deadline: null, ...whereOf(request) }
        : {
            role: "phone",
            id: null,
            pid: crypto.randomUUID(),
            deadline: Date.now() + NO_AGENT_TIMEOUT_MS,
            ...whereOf(request),
          }
      server.serializeAttachment(att)
      this.#state.acceptWebSocket(server, ["phone"])
      if (att.id && agent) {
        if (!this.#send(agent, JSON.stringify({ t: "wopen", id: att.id, path: "/__alma_e2e__" }))) {
          this.#phones.delete(att.id)
          try {
            server.close(1011, "agent disconnected")
          } catch {}
        } else {
          this.#phones.set(att.id, server)
        }
      } else {
        await this.#armPendingAlarm()
      }
    } else {
      return new Response("not found", { status: 404 })
    }
    return new Response(null, { status: 101, webSocket: client })
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const att = ws.deserializeAttachment() as AgentAtt | PhoneAtt | undefined
    if (!att) return
    if (await this.#spend(typeof message === "string" ? message.length : message.byteLength)) return
    if (att.role === "agent") await this.#onAgentMessage(ws, message)
    else await this.#onPhoneMessage(ws, att, message)
  }

  async webSocketClose(ws: WebSocket, _code: number, _reason: string, _wasClean: boolean): Promise<void> {
    const att = ws.deserializeAttachment() as AgentAtt | PhoneAtt | undefined
    if (!att) return
    if (att.role === "agent") {
      if (!att.reg) return
      for (const w of this.#state.getWebSockets("phone")) {
        const pa = w.deserializeAttachment() as PhoneAtt | undefined
        if (pa?.id) {
          try {
            w.close(1011, "agent disconnected")
          } catch {}
        }
      }
      this.#phones.clear()
      return
    }
    await this.#state.storage.delete(EARLY(att.pid))
    if (att.id) {
      this.#phones.delete(att.id)
      const agent = this.#agentSocket()
      if (agent) this.#send(agent, JSON.stringify({ t: "wclose", id: att.id, code: 1000 }))
    }
  }

  async #onAgentMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string") return
    // biome-ignore lint/suspicious/noExplicitAny: upstream relay-kit code, kept as vendored
    let msg: any
    try {
      msg = JSON.parse(message)
    } catch {
      return
    }
    switch (msg.t) {
      case "register": {
        for (const other of this.#state.getWebSockets("agent")) {
          if (other === ws) continue
          other.serializeAttachment({ role: "agent", reg: false } as AgentAtt)
          try {
            other.close(4000, "Another agent took over this pairing")
          } catch {}
        }
        ws.serializeAttachment({ role: "agent", reg: true } as AgentAtt)
        this.#send(ws, JSON.stringify({ t: "registered" }))
        for (const p of this.#state.getWebSockets("phone")) {
          const pa = p.deserializeAttachment() as PhoneAtt | undefined
          if (pa && !pa.id) await this.#openTunnel(p, pa)
        }
        break
      }
      case "wmsg": {
        const phone = this.#phoneById(String(msg.id))
        if (!phone) return
        try {
          if (typeof msg.s === "string") phone.send(msg.s)
          else if (typeof msg.b === "string") phone.send(b64ToArrayBuffer(msg.b))
        } catch {}
        break
      }
      case "wclose": {
        const phone = this.#phoneById(String(msg.id))
        if (!phone) return
        const pa = phone.deserializeAttachment() as PhoneAtt | undefined
        if (pa) {
          pa.id = null
          phone.serializeAttachment(pa)
        }
        this.#phones.delete(String(msg.id))
        try {
          phone.close(msg.code ?? 1000, String(msg.reason ?? ""))
        } catch {}
        break
      }
    }
  }

  async #onPhoneMessage(ws: WebSocket, att: PhoneAtt, message: string | ArrayBuffer): Promise<void> {
    if (att.id) {
      const agent = this.#agentSocket()
      if (!agent) return
      this.#send(agent, JSON.stringify(this.#wrap(att.id, message)))
      return
    }
    const agent = this.#agentSocket()
    if (agent) {
      const id = await this.#openTunnel(ws, att, agent)
      if (!id) return
      this.#send(agent, JSON.stringify(this.#wrap(id, message)))
      return
    }
    const key = EARLY(att.pid)
    const buf = (await this.#state.storage.get<{ s?: string; b?: string }[]>(key)) ?? []
    const buffered = buf.reduce((n, f) => n + (f.s?.length ?? f.b?.length ?? 0), 0)
    const incoming = typeof message === "string" ? message.length : message.byteLength
    if (buf.length < EARLY_MAX_FRAMES && buffered + incoming <= EARLY_MAX_BYTES) {
      buf.push(typeof message === "string" ? { s: message } : { b: abToB64(message) })
      await this.#state.storage.put(key, buf)
    }
    if (att.deadline === null) {
      att.deadline = Date.now() + NO_AGENT_TIMEOUT_MS
      ws.serializeAttachment(att)
    }
    await this.#armPendingAlarm()
  }

  async alarm(): Promise<void> {
    const now = Date.now()
    for (const ws of this.#state.getWebSockets("phone")) {
      const att = ws.deserializeAttachment() as PhoneAtt | undefined
      if (!att || att.id || att.deadline === null || now < att.deadline) continue
      try {
        ws.close(4404, "No agent connected for this pairing")
      } catch {}
    }
    await this.#armPendingAlarm()
  }

  async #openTunnel(ws: WebSocket, att: PhoneAtt, agent?: WebSocket | null): Promise<string | null> {
    // biome-ignore lint/style/noParameterAssign: upstream relay-kit code, kept as vendored
    agent ??= this.#agentSocket()
    if (!agent) return null
    const id = crypto.randomUUID()
    att.id = id
    att.deadline = null
    ws.serializeAttachment(att)
    if (!this.#send(agent, JSON.stringify({ t: "wopen", id, path: "/__alma_e2e__" }))) {
      att.id = null
      ws.serializeAttachment(att)
      try {
        ws.close(1011, "agent disconnected")
      } catch {}
      return null
    }
    this.#phones.set(id, ws)
    const key = EARLY(att.pid)
    const early = await this.#state.storage.get<{ s?: string; b?: string }[]>(key)
    if (early) {
      for (const f of early)
        this.#send(agent, JSON.stringify(this.#wrap(id, f.s !== undefined ? f.s : b64ToArrayBuffer(f.b!))))
      await this.#state.storage.delete(key)
    }
    return id
  }

  async #armPendingAlarm(): Promise<void> {
    let next: number | null = null
    for (const ws of this.#state.getWebSockets("phone")) {
      const att = ws.deserializeAttachment() as PhoneAtt | undefined
      if (att && !att.id && att.deadline !== null) next = next === null ? att.deadline : Math.min(next, att.deadline)
    }
    if (next !== null) await this.#state.storage.setAlarm(next)
  }

  #wrap(
    id: string,
    message: string | ArrayBuffer,
  ): { t: "wmsg"; id: string; s: string } | { t: "wmsg"; id: string; b: string } {
    return typeof message === "string" ? { t: "wmsg", id, s: message } : { t: "wmsg", id, b: abToB64(message) }
  }

  #agentSocket(): WebSocket | null {
    for (const ws of this.#state.getWebSockets("agent")) {
      const att = ws.deserializeAttachment() as AgentAtt | undefined
      if (att?.reg) return ws
    }
    return null
  }

  #phoneById(id: string): WebSocket | null {
    const hit = this.#phones.get(id)
    if (hit) return hit
    for (const ws of this.#state.getWebSockets("phone")) {
      const att = ws.deserializeAttachment() as PhoneAtt | undefined
      if (att?.id) this.#phones.set(att.id, ws)
    }
    return this.#phones.get(id) ?? null
  }

  async #overBudget(): Promise<boolean> {
    const day = new Date().toISOString().slice(0, 10)
    if (this.#day !== day) {
      this.#day = day
      this.#bytes = (await this.#state.storage.get<number>(`bytes:${day}`)) ?? 0
      this.#saved = this.#bytes
    }
    return this.#bytes >= DAILY_BYTES
  }

  async #spend(size: number): Promise<boolean> {
    if (await this.#overBudget()) return true
    this.#bytes += size
    if (this.#bytes - this.#saved >= PERSIST_EVERY || this.#bytes >= DAILY_BYTES) {
      this.#saved = this.#bytes
      await this.#state.storage.put(`bytes:${this.#day}`, this.#bytes)
    }
    if (this.#bytes < DAILY_BYTES) return false
    for (const ws of this.#state.getWebSockets()) {
      try {
        ws.close(4429, "this pairing used its relay budget for today")
      } catch {}
    }
    return true
  }

  #send(ws: WebSocket, data: string): boolean {
    try {
      ws.send(data)
      return true
    } catch {
      return false
    }
  }
}
