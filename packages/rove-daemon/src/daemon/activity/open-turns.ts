import { readFile } from "node:fs/promises"
import { ABSENT_MS } from "../../client/emptied-host.ts"
import type { EngineActivityKind, TurnInterruption } from "../contracts/contracts.ts"
import { logDaemonError, logDaemonInfo } from "../infra/crash-log.ts"
import { serialized, writeJsonAtomic } from "../infra/json-file.ts"
import { OWNER_ONLY_FILE_MODE } from "../infra/owner-only.ts"

export interface OpenTurn {
  readonly taskId: string
  readonly tabId: string
  readonly startedAt: number
  readonly generation?: string
  readonly hostPid?: number
  readonly seenAt?: number
}

export interface TurnSession {
  readonly key: string
  readonly alive: boolean
  readonly restored?: boolean
  readonly generation?: string
  readonly exit?: { readonly code: number | null; readonly signal: string | null } | null
  readonly interruptedAt?: number
}

export interface HostListing {
  readonly pid: number | null
  readonly sessions: readonly TurnSession[]
}

export type TurnVerdict = "keep" | "close" | "engine_exit" | "restart"

const SIGINT_CODE = 130

export function exitedByUser(exit: { readonly code?: number | null; readonly signal?: string | null }): boolean {
  if (exit.signal) return exit.signal === "SIGINT"
  return exit.code === 0 || exit.code === SIGINT_CODE
}

export function judgeTurn(turn: OpenTurn, session: TurnSession | undefined, hostPid: number | null): TurnVerdict {
  const same = session && (turn.generation === undefined || turn.generation === session.generation)
  if (same) {
    if ((session.interruptedAt ?? 0) >= turn.startedAt) return "close"
    if (session.alive) return "keep"
    if (session.restored) return "restart"
    return !session.exit || exitedByUser(session.exit) ? "close" : "engine_exit"
  }
  return turn.hostPid === hostPid ? "close" : "restart"
}

export interface TurnEdge {
  readonly kind: "start" | "end"
  readonly taskId: string
  readonly tabId: string
  readonly at: number
  readonly running: readonly OpenTurn[]
}

export interface OpenTurnsDeps {
  readonly path: string
  readonly hostPid: () => Promise<number | null>
  readonly hostGone: () => Promise<boolean>
  readonly resumable: (taskId: string, tabId: string) => boolean
  readonly onInterrupted: (taskId: string, tabId: string, cut: TurnInterruption, at: number) => Promise<void>
  readonly onTurn?: (edge: TurnEdge) => void
  readonly drain?: () => Promise<void>
  readonly ownerOf?: (taskId: string, tabId: string) => string
  readonly now?: () => number
  readonly confirmMs?: number
}

const SEEN_EVERY_MS = 60_000

export const tabKey = (taskId: string, tabId: string) => `${taskId}::${tabId}`

function readTurn(value: unknown): OpenTurn | null {
  const t = value as Partial<OpenTurn> | null
  if (typeof t?.taskId !== "string" || typeof t.tabId !== "string" || typeof t.startedAt !== "number") return null
  return {
    taskId: t.taskId,
    tabId: t.tabId,
    startedAt: t.startedAt,
    ...(typeof t.generation === "string" ? { generation: t.generation } : {}),
    ...(typeof t.hostPid === "number" ? { hostPid: t.hostPid } : {}),
    ...(typeof t.seenAt === "number" ? { seenAt: t.seenAt } : {}),
  }
}

export class OpenTurns {
  private readonly turns = new Map<string, OpenTurn>()
  private readonly now: () => number
  private readonly absentSince = new Map<string, number>()
  private readonly endedAt = new Map<string, number>()
  private reconciling = false

  constructor(private readonly deps: OpenTurnsDeps) {
    this.now = deps.now ?? Date.now
  }

  async init(): Promise<void> {
    try {
      const { turns } = JSON.parse(await readFile(this.deps.path, "utf8")) as { turns?: unknown }
      for (const turn of (Array.isArray(turns) ? turns : []).map(readTurn))
        if (turn) this.turns.set(tabKey(turn.taskId, turn.tabId), turn)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") logDaemonError("open-turns-load", err)
    }
  }

  list(): OpenTurn[] {
    return [...this.turns.values()]
  }

  async report(taskId: string, tabId: string, kind: EngineActivityKind, at = this.now()): Promise<void> {
    const key = tabKey(taskId, tabId)
    if (at < Math.max(this.turns.get(key)?.startedAt ?? 0, this.endedAt.get(key) ?? 0)) return
    if (kind === "turn-start") {
      const turn = { taskId, tabId, startedAt: at }
      if (!this.turns.has(key)) this.deps.onTurn?.({ kind: "start", taskId, tabId, at, running: this.list() })
      this.turns.set(key, turn)
      const hostPid = await this.deps.hostPid()
      if (hostPid && this.turns.get(key) === turn) this.turns.set(key, { ...turn, hostPid })
      await this.save()
    } else if (kind === "turn-complete" || kind === "turn-failed" || kind === "turn-interrupted") {
      this.endedAt.set(key, at)
      await this.close(taskId, tabId, at)
    }
  }

  isOpen(taskId: string, tabId: string): boolean {
    return this.turns.has(tabKey(taskId, tabId))
  }

  async close(taskId: string, tabId: string, at = this.now()): Promise<void> {
    this.absentSince.delete(tabKey(taskId, tabId))
    const running = this.list()
    if (!this.turns.delete(tabKey(taskId, tabId))) return
    this.deps.onTurn?.({ kind: "end", taskId, tabId, at, running })
    await this.save()
  }

  async closeTask(taskId: string): Promise<void> {
    const mine = this.list().filter((turn) => turn.taskId === taskId)
    for (const turn of mine) this.turns.delete(tabKey(turn.taskId, turn.tabId))
    if (mine.length > 0) await this.save()
  }

  async died(
    taskId: string,
    tabId: string,
    exit: { readonly code?: number | null; readonly signal?: string | null },
    at: number,
  ): Promise<void> {
    await this.deps.drain?.()
    const turn = this.turns.get(tabKey(taskId, tabId))
    if (!turn || turn.startedAt > at) return
    await this.settle(turn, exitedByUser(exit) ? "close" : "engine_exit", at, at)
  }

  async reconcile(host: HostListing | null, askedAt: number): Promise<void> {
    if (this.reconciling || this.turns.size === 0) return
    this.reconciling = true
    try {
      await this.deps.drain?.()
      if (!host && !(await this.confirmHostGone())) return
      const sessions = host?.sessions ?? []
      const hostPid = host?.pid ?? null
      const byKey = new Map(
        sessions.map((s) => {
          const [taskId = "", tabId = ""] = s.key.split("::")
          return [tabKey(this.deps.ownerOf?.(taskId, tabId) ?? taskId, s.key.slice(taskId.length + 2)), s]
        }),
      )
      const stampAll = this.list().some((turn) => askedAt - (turn.seenAt ?? turn.startedAt) >= SEEN_EVERY_MS)
      let bound = false
      for (const [key, turn] of [...this.turns]) {
        if (turn.startedAt >= askedAt || this.turns.get(key) !== turn) continue
        const session = byKey.get(key)
        const verdict = judgeTurn(turn, session, hostPid)
        if (session) this.absentSince.delete(key)
        else if (host) {
          const since = this.absentSince.get(key) ?? askedAt
          this.absentSince.set(key, since)
          if (askedAt - since < ABSENT_MS) continue
        }
        if (verdict !== "keep") {
          await this.settle(turn, verdict, askedAt, turn.seenAt ?? turn.startedAt)
        } else if (turn.generation !== session?.generation || (hostPid && turn.hostPid !== hostPid) || stampAll) {
          const host = hostPid ? { hostPid } : {}
          this.turns.set(key, { ...turn, ...host, generation: session?.generation, seenAt: askedAt })
          bound = true
        }
      }
      if (bound) await this.save()
    } finally {
      this.reconciling = false
    }
  }

  private async confirmHostGone(): Promise<boolean> {
    if (!(await this.deps.hostGone())) return false
    await new Promise((resolve) => setTimeout(resolve, this.deps.confirmMs ?? 1_000))
    return await this.deps.hostGone()
  }

  private async settle(
    turn: OpenTurn,
    verdict: Exclude<TurnVerdict, "keep">,
    at: number,
    stoppedAt: number,
  ): Promise<void> {
    const { taskId, tabId, startedAt } = turn
    if (verdict !== "close" && this.deps.resumable(taskId, tabId)) {
      logDaemonInfo("open-turns", `${taskId}/${tabId} was cut off mid-turn (${verdict})`)
      await this.deps.onInterrupted(taskId, tabId, { reason: verdict, startedAt, stoppedAt }, at)
    }
    if (this.turns.get(tabKey(taskId, tabId)) !== turn) return
    await this.close(taskId, tabId)
  }

  private async save(): Promise<void> {
    await serialized(this.deps.path, () =>
      writeJsonAtomic(this.deps.path, { version: 1, turns: this.list() }, { mode: OWNER_ONLY_FILE_MODE }),
    ).catch((err) => logDaemonError("open-turns-save", err))
  }
}
