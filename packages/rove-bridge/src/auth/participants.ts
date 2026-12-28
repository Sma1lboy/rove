import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import {
  type Participant,
  type ParticipantView,
  type PublicParticipant,
  participantErrorOf,
} from "@sma1lboy/rove-daemon/daemon/contracts/participant-contracts.ts"
import { DEFAULT_RELAY_SERVER } from "../cli-args.ts"
import type { TranscriptFeed } from "../feeds/transcript-feed.ts"
import { AREA_OPS } from "../ops/index.ts"
import type { BridgeApi } from "../ops/types.ts"
import { BridgeError, optStr, str } from "../transport/protocol.ts"
import type { WebRoot } from "../transport/web-static.ts"
import { relayLink } from "./auth.ts"
import { type Room, type RoomHost, type Visitor, newRoomKey, openRoom, roomHello } from "./room.ts"

export const PARTICIPANT_TOKEN_PREFIX = "part-"
const PARTICIPANT_OPS = new Set([
  "hello",
  "output.read",
  "transcript.subscribe",
  "transcript.unsubscribe",
  "participant.view",
  "participant.say",
  "participant.takeBack",
])

interface LiveParticipant {
  readonly saved: Participant
  readonly room: Room
  stop(): void
}

export interface ParticipantDeps extends RoomHost {
  readonly api: BridgeApi
  readonly transcripts: Pick<TranscriptFeed, "subscribe" | "poke">
  readonly roveVersion: string
  readonly titleOf: (taskId: string) => Promise<string | null>
  readonly now?: () => number
  readonly log?: (line: string) => void
}

export interface ParticipantListResult {
  readonly participants: readonly PublicParticipant[]
  readonly offered: boolean
  readonly reason?: string
  readonly skipsPrompts?: true
}

const shown = ({ id, taskId, name, createdAt, expiresAt }: Participant): PublicParticipant => ({
  id,
  taskId,
  name,
  createdAt,
  expiresAt,
})

function mapError(err: unknown): never {
  if (err instanceof BridgeError) throw err
  const known = participantErrorOf(err)
  if (known) throw new BridgeError(known.code, known.message)
  throw err
}

export class ParticipantLinks {
  private readonly live = new Map<string, LiveParticipant>()
  private readonly pushing = new Set<string>()
  private readonly pushAgain = new Set<string>()
  private readonly now: () => number
  private readonly log: (line: string) => void
  private closed = false

  constructor(private readonly deps: ParticipantDeps) {
    this.now = deps.now ?? Date.now
    this.log = deps.log ?? console.error
  }

  async sync(): Promise<void> {
    if (this.closed) return
    try {
      const { participants } = await this.deps.api.rpc<{ participants: readonly Participant[] }>("participant.list", {})
      if (this.closed) return
      const active = new Map<string, Participant>()
      for (const one of participants) if (this.lasts(one)) active.set(one.id, one)
      for (const [id, entry] of [...this.live]) {
        const next = active.get(id)
        if (!next || next.code !== entry.saved.code || next.sha256 !== entry.saved.sha256) this.cut(id)
      }
      for (const one of active.values()) {
        if (!this.live.has(one.id)) this.open(one)
      }
    } catch (err) {
      this.log(`[rove-bridge] participants sync: ${errorMessage(err)}`)
    }
  }

  async list(taskId: string): Promise<ParticipantListResult> {
    try {
      const res = await this.deps.api.rpc<{
        participants: readonly Participant[]
        offered?: boolean
        reason?: string
        skipsPrompts?: boolean
      }>("participant.list", { taskId })
      return {
        participants: res.participants.map(shown),
        offered: res.offered === true,
        ...(res.reason ? { reason: res.reason } : {}),
        ...(res.skipsPrompts ? { skipsPrompts: true as const } : {}),
      }
    } catch (err) {
      mapError(err)
    }
  }

  async invite(
    taskId: string,
    name: string,
  ): Promise<{ readonly participant: PublicParticipant; readonly link: string }> {
    const { key, token } = newRoomKey(PARTICIPANT_TOKEN_PREFIX)
    try {
      const { participant } = await this.deps.api.rpc<{ participant: Participant }>("participant.invite", {
        taskId,
        name,
        code: key.code,
        sha256: key.sha256,
      })
      if (!this.closed) this.open(participant)
      return {
        participant: shown(participant),
        link: relayLink({ server: this.deps.server(), code: participant.code, token }),
      }
    } catch (err) {
      mapError(err)
    }
  }

  async end(id: string): Promise<{ readonly ended: boolean; readonly landing: boolean }> {
    const had = this.live.get(id)
    const taskId = had?.saved.taskId
    this.cut(id)
    try {
      const res = await this.deps.api.rpc<{ ended: boolean; landing: boolean }>("participant.end", { id })
      if (taskId) this.notifyTask(taskId)
      return res
    } catch (err) {
      mapError(err)
    }
  }

  notifyTask(taskId: string): void {
    for (const entry of this.live.values()) {
      if (entry.saved.taskId === taskId && entry.room.visitors > 0) this.pushView(entry)
    }
  }

  notifyAll(): void {
    for (const entry of this.live.values()) {
      if (entry.room.visitors > 0) this.pushView(entry)
    }
  }

  close(): void {
    this.closed = true
    for (const entry of this.live.values()) entry.stop()
    this.live.clear()
  }

  private lasts(one: Participant): boolean {
    return Date.parse(one.expiresAt) > this.now()
  }

  private cut(id: string): void {
    const entry = this.live.get(id)
    if (!entry) return
    this.live.delete(id)
    entry.stop()
  }

  private open(saved: Participant): void {
    this.cut(saved.id)
    const room = openRoom(this.deps, saved, {
      ops: PARTICIPANT_OPS,
      admits: () => this.live.has(saved.id) && this.lasts(saved),
      answer: (visitor, op, args) => this.handle(saved, visitor, op, args),
      refused: (code) => {
        if (code === "TASK_NOT_FOUND" || code === "PARTICIPANT_GONE") this.cut(saved.id)
      },
    })
    const timer = setTimeout(() => this.cut(saved.id), Math.max(0, Date.parse(saved.expiresAt) - this.now()))
    timer.unref?.()
    this.live.set(saved.id, {
      saved,
      room,
      stop: () => {
        clearTimeout(timer)
        room.stop()
      },
    })
  }

  private pushView(entry: LiveParticipant): void {
    const { id } = entry.saved
    if (this.pushing.has(id)) {
      this.pushAgain.add(id)
      return
    }
    this.pushing.add(id)
    void this.deps.api
      .rpc<ParticipantView>("participant.view", { id })
      .then(
        (view) => {
          if (this.live.get(id) === entry) entry.room.broadcast("participant.update", view)
        },
        (err) => {
          const known = participantErrorOf(err)
          if (known?.code === "PARTICIPANT_GONE") this.cut(id)
        },
      )
      .finally(() => {
        this.pushing.delete(id)
        if (this.pushAgain.delete(id) && this.live.get(id) === entry && entry.room.visitors > 0) this.pushView(entry)
      })
  }

  private async handle(
    saved: Participant,
    visitor: Visitor,
    op: string,
    a: Readonly<Record<string, unknown>>,
  ): Promise<unknown> {
    if (!this.live.has(saved.id) || !this.lasts(saved)) {
      this.cut(saved.id)
      throw new BridgeError("PARTICIPANT_GONE", "the owner ended this invitation")
    }
    const { taskId } = saved
    const title = await this.deps.titleOf(taskId)
    if (title === null) throw new BridgeError("TASK_NOT_FOUND", "this session is gone")
    switch (op) {
      case "hello":
        return {
          ...roomHello(this.deps.roveVersion),
          participant: {
            id: saved.id,
            taskId,
            title,
            name: saved.name,
            expiresAt: saved.expiresAt,
          },
        }
      case "output.read": {
        const { tab: _tab, session: _session, ...rest } = a
        const spec = AREA_OPS["output.read"]
        if (!spec) throw new BridgeError("UNKNOWN_OP", "output.read")
        return spec.run({ ...rest, taskId, visitor: true }, { api: this.deps.api })
      }
      case "transcript.subscribe": {
        visitor.release(taskId)
        const unsub = this.deps.transcripts.subscribe(
          { taskId, cursor: optStr(a, "cursor") ?? null, visitor: true },
          (update) => visitor.push("transcript.update", update),
        )
        visitor.hold(taskId, unsub)
        return { streaming: true }
      }
      case "transcript.unsubscribe":
        visitor.release(taskId)
        return {}
      case "participant.view":
        return await this.deps.api.rpc<ParticipantView>("participant.view", { id: saved.id }).catch(mapError)
      case "participant.say": {
        const text = str(a, "text")
        const once = str(a, "once")
        const result = await this.deps.api
          .rpc<{ id: string }>("participant.say", { id: saved.id, text, once })
          .catch(mapError)
        this.deps.transcripts.poke(taskId)
        this.notifyTask(taskId)
        return result
      }
      case "participant.takeBack": {
        const queueId = str(a, "queueId")
        const result = await this.deps.api
          .rpc<{ cancelled: boolean; reason?: string }>("participant.takeBack", { id: saved.id, queueId })
          .catch(mapError)
        this.notifyTask(taskId)
        return result
      }
    }
    throw new BridgeError("FORBIDDEN", `a participant cannot ${op}`)
  }
}

export function participantDeps(o: {
  web: WebRoot | undefined
  api: BridgeApi
  transcripts: ParticipantDeps["transcripts"]
  relay: () => string | undefined
}): { participants?: ParticipantLinks } {
  if (!o.web) return {}
  const participants = new ParticipantLinks({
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
  return { participants }
}

export function participantOp(
  participants: Pick<ParticipantLinks, "invite" | "end" | "list"> | undefined,
  op: string,
  a: Readonly<Record<string, unknown>>,
): unknown {
  if (op === "participant.list")
    return participants ? participants.list(str(a, "taskId")) : { participants: [], offered: false }
  if (!participants)
    throw new BridgeError("UNSUPPORTED", "participant links are for the browser client: run `rove --web`")
  if (op === "participant.invite") return participants.invite(str(a, "taskId"), str(a, "name"))
  return participants.end(str(a, "id"))
}
