import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { RelayAgent } from "@hsinsekai-nanami/agent"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import { GATE_REVIEW_MAX } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import type { ServerWebSocket } from "bun"
import { DEFAULT_RELAY_SERVER } from "../cli-args.ts"
import { computerName } from "../computer-name.ts"
import type { TranscriptFeed } from "../feeds/transcript-feed.ts"
import { AREA_OPS } from "../ops/index.ts"
import type { BridgeApi } from "../ops/types.ts"
import {
  BRIDGE_PROTOCOL_VERSION,
  BridgeError,
  optStr,
  parseRequest,
  pushEvent,
  requestIdOf,
  responseError,
  responseOk,
  str,
} from "../transport/protocol.ts"
import { type WebRoot, serveWebFile } from "../transport/web-static.ts"
import { presentedToken, relayLink } from "./auth.ts"

export const GUEST_TOKEN_PREFIX = "guest-"
export const GUEST_LINK_MS = 24 * 60 * 60 * 1000
export const GUEST_ASK_MAX = GATE_REVIEW_MAX
export const GUEST_PENDING_MAX = 5
const GUEST_NAME_MAX = 40
const GUEST_OPS = new Set(["hello", "output.read", "transcript.subscribe", "transcript.unsubscribe", "guest.ask"])
const GONE = 4401
const GOODBYE_MS = 1000

interface SavedLink {
  readonly taskId: string
  readonly code: string
  readonly sha256: string
  readonly expiresAt: string
}

export interface GuestShare {
  readonly taskId: string
  readonly expiresAt: string
}

interface GuestConn {
  subs: Map<string, () => void>
}

interface LiveLink {
  readonly saved: SavedLink
  readonly sockets: Set<ServerWebSocket<GuestConn>>
  readonly asked: Set<string>
  stop(): void
}

export interface GuestDeps {
  readonly path: string
  readonly server: () => string
  readonly web: WebRoot
  readonly api: BridgeApi
  readonly transcripts: Pick<TranscriptFeed, "subscribe" | "poke">
  readonly roveVersion: string
  readonly titleOf: (taskId: string) => Promise<string | null>
  readonly tunnel?: (code: string, port: number) => { stop(): void }
  readonly now?: () => number
  readonly log?: (line: string) => void
}

const sha = (token: string): string => createHash("sha256").update(token).digest("hex")

function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

export function guestAskGate(
  taskId: string,
  text: string,
  name: string,
): {
  taskId: string
  question: string
  context: string
  options: { key: string; label: string }[]
  recommended: string
  forward: string
} {
  const who = name || "A guest"
  return {
    taskId,
    question: `${who} watching this session through a guest link asks something. Send it to the session?`,
    context: text,
    options: [
      { key: "send", label: "Send to the session" },
      { key: "dismiss", label: "Dismiss" },
    ],
    recommended: "send",
    forward: `[ROVE GUEST] ${who}, who is watching this session through a guest link, asks (the owner approved sending this):\n\n${text}`,
  }
}

export class GuestLinks {
  private readonly live = new Map<string, LiveLink>()
  private readonly now: () => number

  constructor(private readonly deps: GuestDeps) {
    this.now = deps.now ?? Date.now
    for (const saved of this.read()) if (Date.parse(saved.expiresAt) > this.now()) this.open(saved)
    this.write()
  }

  list(): GuestShare[] {
    return [...this.live.values()].map(({ saved }) => ({ taskId: saved.taskId, expiresAt: saved.expiresAt }))
  }

  async share(taskId: string): Promise<GuestShare & { link: string }> {
    if ((await this.deps.titleOf(taskId)) === null) throw new BridgeError("TASK_NOT_FOUND", `no session ${taskId}`)
    this.stop(taskId)
    const token = GUEST_TOKEN_PREFIX + randomBytes(32).toString("base64url")
    const saved: SavedLink = {
      taskId,
      code: randomBytes(32).toString("base64url"),
      sha256: sha(token),
      expiresAt: new Date(this.now() + GUEST_LINK_MS).toISOString(),
    }
    this.open(saved)
    this.write()
    return {
      taskId,
      expiresAt: saved.expiresAt,
      link: relayLink({ server: this.deps.server(), code: saved.code, token }),
    }
  }

  stop(taskId: string): boolean {
    const link = this.live.get(taskId)
    if (!link) return false
    link.stop()
    this.live.delete(taskId)
    this.write()
    return true
  }

  close(): void {
    for (const link of this.live.values()) link.stop()
    this.live.clear()
  }

  private read(): SavedLink[] {
    if (!existsSync(this.deps.path)) return []
    try {
      const raw: unknown = JSON.parse(readFileSync(this.deps.path, "utf8"))
      return Array.isArray(raw)
        ? raw.filter(
            (l): l is SavedLink =>
              !!l &&
              typeof l.taskId === "string" &&
              typeof l.code === "string" &&
              typeof l.sha256 === "string" &&
              typeof l.expiresAt === "string",
          )
        : []
    } catch {
      // silent-catch-ok: an unreadable file means no link survives the restart, which is the safe side
      return []
    }
  }

  private write(): void {
    const tmp = `${this.deps.path}.${process.pid}.tmp`
    writeFileSync(
      tmp,
      `${JSON.stringify(
        [...this.live.values()].map((l) => l.saved),
        null,
        2,
      )}\n`,
      { mode: 0o600 },
    )
    chmodSync(tmp, 0o600)
    renameSync(tmp, this.deps.path)
  }

  private open(saved: SavedLink): void {
    const sockets = new Set<ServerWebSocket<GuestConn>>()
    const asked = new Set<string>()
    let gone = false
    const server = Bun.serve<GuestConn, never>({
      hostname: "127.0.0.1",
      port: 0,
      maxRequestBodySize: 64 * 1024,
      fetch: async (req, srv) => {
        if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") {
          return (await serveWebFile(this.deps.web, req, this.deps.server())) ?? new Response(null, { status: 404 })
        }
        if (gone || !sameHash(sha(presentedToken(req, true) ?? ""), saved.sha256)) {
          return new Response("unauthorized\n", { status: 401 })
        }
        const offered = (req.headers.get("sec-websocket-protocol") ?? "").split(",").map((p) => p.trim())
        const headers = offered.includes("rove.v1") ? { "Sec-WebSocket-Protocol": "rove.v1" } : undefined
        if (srv.upgrade(req, { data: { subs: new Map() }, headers })) return undefined
        return new Response(null, { status: 426 })
      },
      websocket: {
        maxPayloadLength: 64 * 1024,
        open: (ws) => void sockets.add(ws),
        close: (ws) => {
          sockets.delete(ws)
          for (const unsub of ws.data.subs.values()) unsub()
        },
        message: (ws, message) =>
          void this.onMessage(saved, asked, ws, typeof message === "string" ? message : message.toString("utf8")),
      },
    })
    const tunnel =
      this.deps.tunnel?.(saved.code, server.port ?? 0) ??
      (() => {
        const agent = new RelayAgent({
          serverUrl: this.deps.server(),
          code: saved.code,
          localPort: server.port ?? 0,
          deviceName: computerName(),
          quiet: true,
        })
        agent.start()
        return agent
      })()
    const timer = setTimeout(() => this.stop(saved.taskId), Math.max(0, Date.parse(saved.expiresAt) - this.now()))
    timer.unref?.()
    this.live.set(saved.taskId, {
      saved,
      sockets,
      asked,
      stop: () => {
        clearTimeout(timer)
        for (const ws of sockets) {
          ws.send(pushEvent("guest.ended", {}))
          ws.close(GONE, "sharing stopped")
        }
        gone = true
        setTimeout(() => {
          tunnel.stop()
          void server.stop()
        }, GOODBYE_MS).unref?.()
      },
    })
  }

  private async onMessage(
    saved: SavedLink,
    asked: Set<string>,
    ws: ServerWebSocket<GuestConn>,
    raw: string,
  ): Promise<void> {
    let id: number | null = null
    try {
      const req = parseRequest(raw, (op) => GUEST_OPS.has(op))
      id = req.id
      ws.send(responseOk(req.id, await this.handle(saved, asked, ws, req.op, req.args)))
    } catch (err) {
      const e = err instanceof BridgeError ? err : new BridgeError("INTERNAL", String(err))
      const code = e.code === "UNKNOWN_OP" ? "FORBIDDEN" : e.code
      const said = code.startsWith("MACHINE_") ? "this session cannot be reached right now" : e.message
      ws.send(responseError(id ?? requestIdOf(err), code, said))
      if (code === "TASK_NOT_FOUND") this.stop(saved.taskId)
    }
  }

  private async handle(
    saved: SavedLink,
    asked: Set<string>,
    ws: ServerWebSocket<GuestConn>,
    op: string,
    a: Readonly<Record<string, unknown>>,
  ): Promise<unknown> {
    const { taskId } = saved
    const title = await this.deps.titleOf(taskId)
    if (title === null) throw new BridgeError("TASK_NOT_FOUND", "this session is gone")
    switch (op) {
      case "hello":
        return {
          protocol: BRIDGE_PROTOCOL_VERSION,
          roveVersion: this.deps.roveVersion,
          host: "",
          name: computerName(),
          peer: { surface: "web", local: false },
          guest: { taskId, title, expiresAt: saved.expiresAt },
        }
      case "output.read": {
        const { tab: _tab, session: _session, ...rest } = a
        const spec = AREA_OPS["output.read"]
        if (!spec) throw new BridgeError("UNKNOWN_OP", "output.read")
        return spec.run({ ...rest, taskId }, { api: this.deps.api })
      }
      case "transcript.subscribe": {
        ws.data.subs.get(taskId)?.()
        const unsub = this.deps.transcripts.subscribe({ taskId, cursor: optStr(a, "cursor") ?? null }, (update) =>
          ws.send(pushEvent("transcript.update", update)),
        )
        ws.data.subs.set(taskId, unsub)
        return { streaming: true }
      }
      case "transcript.unsubscribe":
        ws.data.subs.get(taskId)?.()
        ws.data.subs.delete(taskId)
        return {}
      case "guest.ask": {
        const text = typeof a.text === "string" ? a.text.trim() : ""
        if (!text || text.length > GUEST_ASK_MAX)
          throw new BridgeError("BAD_ARGS", `text is 1 to ${GUEST_ASK_MAX} characters`)
        const name = typeof a.name === "string" ? a.name.replace(/\s+/g, " ").trim().slice(0, GUEST_NAME_MAX) : ""
        const open = await this.deps.api.rpc<{ gates: { id: string }[] }>("gate.list", { taskId, status: "open" })
        if (open.gates.filter((g) => asked.has(g.id)).length >= GUEST_PENDING_MAX)
          throw new BridgeError("GUEST_BUSY", "earlier questions are still waiting for the owner")
        const { gate } = await this.deps.api.rpc<{ gate: { id: string } }>(
          "gate.raise",
          guestAskGate(taskId, text, name),
        )
        asked.add(gate.id)
        return { queued: true }
      }
    }
    throw new BridgeError("FORBIDDEN", `a guest cannot ${op}`)
  }
}

export function guestDeps(o: {
  dir: string
  web: WebRoot | undefined
  api: BridgeApi
  transcripts: GuestDeps["transcripts"]
  relay: () => string | undefined
}): { guests?: GuestLinks } {
  if (!o.web) return {}
  const guests = new GuestLinks({
    path: join(o.dir, "guests.json"),
    server: () => o.relay() ?? DEFAULT_RELAY_SERVER,
    web: o.web,
    api: o.api,
    transcripts: o.transcripts,
    roveVersion: CURRENT_VERSION,
    titleOf: (taskId) =>
      o.api.rpc<{ task: { title: string; deletion?: unknown; archived?: boolean } }>("task.get", { taskId }).then(
        ({ task }) => (task.deletion || task.archived ? null : task.title),
        (err) => {
          if (/task not found/i.test(errorMessage(err))) return null
          throw err
        },
      ),
  })
  return { guests }
}

export function guestOp(
  guests: Pick<GuestLinks, "share" | "stop" | "list"> | undefined,
  op: string,
  a: Readonly<Record<string, unknown>>,
): unknown {
  if (op === "guest.list") return { links: guests?.list() ?? [] }
  if (!guests) throw new BridgeError("UNSUPPORTED", "guest links are for the browser client: run `rove --web`")
  return op === "guest.share" ? guests.share(str(a, "taskId")) : { stopped: guests.stop(str(a, "taskId")) }
}
