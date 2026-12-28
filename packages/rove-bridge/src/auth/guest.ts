import { join } from "node:path"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import { startFileWatchTrigger } from "@sma1lboy/rove-daemon/daemon/automations/file-watch-trigger.ts"
import { GATE_REVIEW_MAX } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { DEFAULT_RELAY_SERVER } from "../cli-args.ts"
import type { TranscriptFeed } from "../feeds/transcript-feed.ts"
import { AREA_OPS } from "../ops/index.ts"
import type { BridgeApi } from "../ops/types.ts"
import { BridgeError, optStr, str } from "../transport/protocol.ts"
import type { WebRoot } from "../transport/web-static.ts"
import { relayLink } from "./auth.ts"
import { changeLinks, readLinks } from "./link-file.ts"
import { type RoomHost, type RoomKey, type Visitor, newRoomKey, openRoom, roomHello } from "./room.ts"

export const GUEST_TOKEN_PREFIX = "guest-"
export const GUEST_LINK_MS = 24 * 60 * 60 * 1000
export const GUEST_ASK_MAX = GATE_REVIEW_MAX
export const GUEST_PENDING_MAX = 5
const GUEST_NAME_MAX = 40
const FOLLOW_MS = 50
const withoutFileNews = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value, (key, held) => (key === "fileNews" ? undefined : held)))

const GUEST_OPS = new Set(["hello", "output.read", "transcript.subscribe", "transcript.unsubscribe", "guest.ask"])

interface SavedLink extends RoomKey {
  readonly taskId: string
  readonly expiresAt: string
}

const isSaved = (raw: Record<string, unknown>): boolean =>
  [raw.taskId, raw.code, raw.sha256, raw.expiresAt].every((field) => typeof field === "string")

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
  private readonly unfollow: () => void

  constructor(private readonly deps: GuestDeps) {
    this.now = deps.now ?? Date.now
    this.change((links) => links.filter((link) => this.lasts(link)))
    this.unfollow = startFileWatchTrigger({
      filePath: deps.path,
      debounceMs: FOLLOW_MS,
      onTrigger: () => this.follow(),
      onError: (err) => (deps.log ?? console.error)(`[rove-bridge] guest links: ${errorMessage(err)}`),
    })
    for (const saved of this.saved()) this.open(saved)
  }

  list(): GuestShare[] {
    return this.saved().map(({ taskId, expiresAt }) => ({ taskId, expiresAt }))
  }

  async share(taskId: string): Promise<GuestShare & { link: string }> {
    if ((await this.deps.titleOf(taskId)) === null) throw new BridgeError("TASK_NOT_FOUND", `no session ${taskId}`)
    const { key, token } = newRoomKey(GUEST_TOKEN_PREFIX)
    const saved: SavedLink = {
      taskId,
      ...key,
      expiresAt: new Date(this.now() + GUEST_LINK_MS).toISOString(),
    }
    this.change((links) => [...links.filter((link) => link.taskId !== taskId), saved])
    this.follow()
    this.open(saved)
    return {
      taskId,
      expiresAt: saved.expiresAt,
      link: relayLink({ server: this.deps.server(), code: saved.code, token }),
    }
  }

  stop(taskId: string): boolean {
    return this.end((link) => link.taskId === taskId)
  }

  close(): void {
    this.unfollow()
    for (const link of this.live.values()) link.stop()
    this.live.clear()
  }

  private lasts(link: SavedLink): boolean {
    return Date.parse(link.expiresAt) > this.now()
  }

  private saved(): SavedLink[] {
    return readLinks<SavedLink>(this.deps.path, isSaved).filter((link) => this.lasts(link))
  }

  private change(change: (links: readonly SavedLink[]) => readonly SavedLink[]): void {
    changeLinks<SavedLink>(this.deps.path, isSaved, change)
  }

  private end(ends: (link: SavedLink) => boolean): boolean {
    let ended = this.cut(ends)
    this.change((links) => {
      const left = links.filter((link) => !ends(link))
      ended ||= left.length < links.length
      return left
    })
    return ended
  }

  private cut(ends: (link: SavedLink) => boolean): boolean {
    const over = [...this.live.values()].filter((link) => ends(link.saved))
    for (const link of over) {
      link.stop()
      this.live.delete(link.saved.code)
    }
    return over.length > 0
  }

  private follow(): void {
    const codes = new Set(this.saved().map((link) => link.code))
    this.cut((link) => !codes.has(link.code))
  }

  private open(saved: SavedLink): void {
    const endThis = () => this.end((link) => link.code === saved.code)
    const asked = new Set<string>()
    const room = openRoom(this.deps, saved, {
      ops: GUEST_OPS,
      admits: () => this.saved().some((link) => link.code === saved.code),
      answer: (visitor, op, args) => this.handle(saved, asked, visitor, op, args),
      refused: (code) => {
        if (code === "TASK_NOT_FOUND") endThis()
      },
    })
    const timer = setTimeout(endThis, Math.max(0, Date.parse(saved.expiresAt) - this.now()))
    timer.unref?.()
    this.live.set(saved.code, {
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
          ...roomHello(this.deps.roveVersion),
          guest: { taskId, title, expiresAt: saved.expiresAt },
        }
      case "output.read": {
        const { tab: _tab, session: _session, ...rest } = a
        const spec = AREA_OPS["output.read"]
        if (!spec) throw new BridgeError("UNKNOWN_OP", "output.read")
        return withoutFileNews(await spec.run({ ...rest, taskId, visitor: true }, { api: this.deps.api }))
      }
      case "transcript.subscribe": {
        visitor.release(taskId)
        const unsub = this.deps.transcripts.subscribe(
          { taskId, cursor: optStr(a, "cursor") ?? null, visitor: true },
          (update) => visitor.push("transcript.update", withoutFileNews(update)),
        )
        visitor.hold(taskId, unsub)
        return { streaming: true }
      }
      case "transcript.unsubscribe":
        visitor.release(taskId)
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
