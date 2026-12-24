import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import { GATE_REVIEW_MAX } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { DEFAULT_RELAY_SERVER } from "../cli-args.ts"
import { computerName } from "../computer-name.ts"
import type { TranscriptFeed } from "../feeds/transcript-feed.ts"
import { AREA_OPS } from "../ops/index.ts"
import type { BridgeApi } from "../ops/types.ts"
import { BRIDGE_PROTOCOL_VERSION, BridgeError, optStr, str } from "../transport/protocol.ts"
import type { WebRoot } from "../transport/web-static.ts"
import { relayLink } from "./auth.ts"
import { type RoomHost, type RoomKey, type Visitor, newRoomKey, openRoom } from "./room.ts"

export const GUEST_TOKEN_PREFIX = "guest-"
export const GUEST_LINK_MS = 24 * 60 * 60 * 1000
export const GUEST_ASK_MAX = GATE_REVIEW_MAX
export const GUEST_PENDING_MAX = 5
const GUEST_NAME_MAX = 40
const GUEST_OPS = new Set(["hello", "output.read", "transcript.subscribe", "transcript.unsubscribe", "guest.ask"])

interface SavedLink extends RoomKey {
  readonly taskId: string
  readonly expiresAt: string
}

export interface GuestShare {
  readonly taskId: string
  readonly expiresAt: string
}

interface LiveLink {
  readonly saved: SavedLink
  stop(): void
}

export interface GuestDeps extends RoomHost {
  readonly path: string
  readonly api: BridgeApi
  readonly transcripts: Pick<TranscriptFeed, "subscribe" | "poke">
  readonly roveVersion: string
  readonly titleOf: (taskId: string) => Promise<string | null>
  readonly now?: () => number
  readonly log?: (line: string) => void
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
    const { key, token } = newRoomKey(GUEST_TOKEN_PREFIX)
    const saved: SavedLink = {
      taskId,
      ...key,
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
    const { taskId } = saved
    const asked = new Set<string>()
    const room = openRoom(this.deps, saved, {
      ops: GUEST_OPS,
      answer: (visitor, op, args) => this.handle(saved, asked, visitor, op, args),
      refused: (code) => {
        if (code === "TASK_NOT_FOUND") this.stop(taskId)
      },
    })
    const timer = setTimeout(() => this.stop(taskId), Math.max(0, Date.parse(saved.expiresAt) - this.now()))
    timer.unref?.()
    this.live.set(taskId, {
      saved,
      stop: () => {
        clearTimeout(timer)
        room.stop()
      },
    })
  }

  private async handle(
    saved: SavedLink,
    asked: Set<string>,
    visitor: Visitor,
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
        visitor.subs.get(taskId)?.()
        const unsub = this.deps.transcripts.subscribe({ taskId, cursor: optStr(a, "cursor") ?? null }, (update) =>
          visitor.push("transcript.update", update),
        )
        visitor.subs.set(taskId, unsub)
        return { streaming: true }
      }
      case "transcript.unsubscribe":
        visitor.subs.get(taskId)?.()
        visitor.subs.delete(taskId)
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
