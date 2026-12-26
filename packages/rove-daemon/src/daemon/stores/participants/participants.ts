import { randomBytes } from "node:crypto"
import { readFileSync } from "node:fs"
import {
  PARTICIPANTS_PER_SESSION,
  PARTICIPANT_LINK_MS,
  type Participant,
  ParticipantError,
  type ParticipantKey,
  participantName,
} from "../../contracts/participant-contracts.ts"
import { logDaemonError } from "../../infra/crash-log.ts"
import { writeTextAtomicSync } from "../../infra/json-file.ts"
import { OWNER_ONLY_FILE_MODE } from "../../infra/owner-only.ts"
import { salvageUnreadable } from "../store-salvage.ts"

const FIELDS = ["id", "taskId", "name", "code", "sha256", "createdAt", "expiresAt"] as const

const isParticipant = (raw: unknown): raw is Participant =>
  !!raw &&
  typeof raw === "object" &&
  FIELDS.every((field) => typeof (raw as Record<string, unknown>)[field] === "string")

function load(path: string): Participant[] {
  try {
    const saved = JSON.parse(readFileSync(path, "utf8")) as { participants?: unknown }
    if (!Array.isArray(saved.participants)) throw new Error("not a participants file")
    return saved.participants.filter(isParticipant)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") salvageUnreadable(path, "participants-load", err)
    return []
  }
}

export interface ParticipantsDeps {
  readonly path: string
  readonly open: (taskId: string) => boolean
  readonly changed: () => void
  readonly now?: () => number
}

export class Participants {
  private people: readonly Participant[]
  private readonly now: () => number
  private timer: ReturnType<typeof setTimeout> | undefined
  private dropQueued: (ids: ReadonlySet<string>) => void = () => {}

  constructor(private readonly deps: ParticipantsDeps) {
    this.now = deps.now ?? Date.now
    this.people = load(deps.path)
  }

  followedBy(dropQueued: (ids: ReadonlySet<string>) => void): void {
    this.dropQueued = dropQueued
    this.sweep()
  }

  list(taskId?: string): readonly Participant[] {
    return this.people.filter((one) => this.lasts(one) && (taskId === undefined || one.taskId === taskId))
  }

  get(id: string): Participant | undefined {
    return this.people.find((one) => one.id === id && this.lasts(one))
  }

  invite(taskId: string, called: string, key: ParticipantKey): Participant {
    const name = participantName(called)
    if (!name) throw new ParticipantError("BAD_ARGS", "a participant needs a name")
    const here = this.list(taskId)
    if (here.some((one) => one.name.toLowerCase() === name.toLowerCase()))
      throw new ParticipantError("NAME_TAKEN", `someone called ${name} already takes part in this session`)
    if (here.length >= PARTICIPANTS_PER_SESSION)
      throw new ParticipantError(
        "PARTICIPANT_LIMIT",
        `a session takes at most ${PARTICIPANTS_PER_SESSION} participants`,
      )
    const at = this.now()
    const one: Participant = {
      id: `p-${randomBytes(6).toString("hex")}`,
      taskId,
      name,
      code: key.code,
      sha256: key.sha256,
      createdAt: new Date(at).toISOString(),
      expiresAt: new Date(at + PARTICIPANT_LINK_MS).toISOString(),
    }
    const next = [...this.people, one]
    this.save(next)
    this.people = next
    this.moved()
    return one
  }

  end(ends: (one: Participant) => boolean): readonly Participant[] {
    const over = this.people.filter(ends)
    if (over.length === 0) return over
    this.people = this.people.filter((one) => !over.includes(one))
    try {
      this.dropQueued(new Set(over.map((one) => one.id)))
    } finally {
      this.moved()
      this.save(this.people)
    }
    return over
  }

  sweep(): void {
    try {
      this.end((one) => !this.lasts(one))
    } catch (err) {
      logDaemonError("participants-sweep", err)
    }
    this.arm()
  }

  close(): void {
    clearTimeout(this.timer)
  }

  private lasts(one: Participant): boolean {
    return Date.parse(one.expiresAt) > this.now() && this.deps.open(one.taskId)
  }

  private moved(): void {
    this.arm()
    this.deps.changed()
  }

  private arm(): void {
    clearTimeout(this.timer)
    if (this.people.length === 0) return
    const next = Math.min(...this.people.map((one) => Date.parse(one.expiresAt)))
    this.timer = setTimeout(() => this.sweep(), Math.max(1_000, next - this.now()))
    this.timer.unref?.()
  }

  private save(people: readonly Participant[]): void {
    writeTextAtomicSync(
      this.deps.path,
      `${JSON.stringify({ version: 1, participants: people }, null, 2)}\n`,
      OWNER_ONLY_FILE_MODE,
    )
  }
}
