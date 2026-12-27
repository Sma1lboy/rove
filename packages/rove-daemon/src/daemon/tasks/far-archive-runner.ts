import { readFileSync } from "node:fs"
import type { ApiEnvelope, ApiParams } from "@sma1lboy/rove-mod-sdk/contract"
import { deletionTargets, subtreeIds, withOwnedCheckouts } from "../../task-tree.ts"
import type { ArchivePreflightRow, FarArchiveProblem, FarArchiveRequest } from "../contracts/archive-contracts.ts"
import { BOT_CHAT_CONNECTOR } from "../contracts/bot-rows.ts"
import type { MachinesPayload } from "../contracts/channels.ts"
import type { CheckpointsLeft } from "../contracts/child-contracts.ts"
import type { SerializedTask } from "../contracts/protocol.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { serialized, writeJsonAtomic } from "../infra/json-file.ts"
import { OWNER_ONLY_FILE_MODE } from "../infra/owner-only.ts"
import type { DaemonEventBus } from "../runtime/event-bus.ts"

export type FarVerb = (machine: string, verb: string, params: ApiParams) => Promise<ApiEnvelope>

interface Gone {
  readonly taskId: string
  readonly only: readonly string[]
  readonly adopt?: readonly string[]
}

interface Job extends FarArchiveRequest {
  readonly at: number
  readonly covers: Readonly<Record<string, readonly string[]>>
  readonly under: readonly string[]
  readonly children?: readonly string[]
  phase: "waiting" | "sent" | "done"
  undo?: true
  restored?: "ok" | "failed"
  gone: readonly Gone[]
  settled?: true
  problem?: FarArchiveProblem
}

type Refused = FarArchiveProblem["refused"][number]
type Failed = FarArchiveProblem["failed"][number]
type Failure = Omit<Failed, "taskId">
type Outcome = {
  readonly gone: Gone[]
  readonly refused: Refused[]
  readonly failed: Failed[]
  readonly left?: readonly CheckpointsLeft[]
}
interface Result {
  readonly taskId: string
  readonly status: string
  readonly changed?: readonly string[]
  readonly promoted?: readonly string[]
  readonly checkpointsLeft?: readonly CheckpointsLeft[]
  readonly error?: string
  readonly code?: string
}

const KEPT = 100
const KEPT_MS = 24 * 60 * 60_000
const NO_MACHINES: MachinesPayload = { machines: [], tasks: [], live: { activity: {}, changes: {}, tokens: {} } }
const TOO_OLD: ReadonlySet<string> = new Set(["BAD_FLAG", "MACHINE_VERSION_SKEW"])
const UNSURE: ReadonlySet<string> = new Set(["MACHINE_NO_ANSWER", "RPC_ERROR"])

const leaving = (row: { readonly deletion?: { readonly phase: string } }) =>
  row.deletion?.phase === "queued" || row.deletion?.phase === "running"

const failureOf = (envelope: ApiEnvelope & { readonly ok: false }): Failure => ({
  error: envelope.error.message,
  code: envelope.error.code,
})

export class FarArchiveRunner {
  private readonly jobs: Map<string, Job>
  private readonly running = new Set<string>()
  private readonly timers = new Set<ReturnType<typeof setTimeout>>()
  private readonly off: () => void
  private closed = false
  private shown = JSON.stringify({ over: {}, problems: [] })

  constructor(
    private readonly deps: {
      readonly bus: Pick<DaemonEventBus, "publish" | "onPublish" | "latest">
      readonly call: FarVerb
      readonly path: string
      readonly askGapMs?: number
      readonly askForMs?: number
      readonly settleMs?: number
    },
  ) {
    this.jobs = new Map(this.read().map((job) => [job.id, job]))
    this.off = deps.bus.onPublish((event) => {
      if (event.channel === "machines") this.settle()
    })
  }

  resume(): void {
    this.publish()
    for (const [id, saved] of this.jobs) {
      const job: Job = saved.phase === "waiting" && saved.force ? { ...saved, force: undefined } : saved
      this.jobs.set(id, job)
      if (job.phase !== "done" || (job.undo && !job.restored)) this.start(job)
      else if (!job.settled) this.settleLater(job)
    }
  }

  async submit(request: FarArchiveRequest): Promise<void> {
    if (this.jobs.has(request.id)) return
    const rows = this.rows()
    const under = (id: string) => withOwnedCheckouts(rows, subtreeIds(rows, id))
    const chats = (id: string) =>
      rows.filter((row) => row.parentTaskId === id && row.connector === BOT_CHAT_CONNECTOR).map((row) => row.id)
    const open = (ids: readonly string[]) => {
      const archived = new Set(rows.filter((row) => row.archived).map((row) => row.id))
      return ids.filter((id) => !archived.has(id))
    }
    const covers = Object.fromEntries(
      request.taskIds.map((id) => [
        id,
        request.remove
          ? deletionTargets(rows, id, request.cascade)
          : open(request.promote ? withOwnedCheckouts(rows, [id, ...chats(id)]) : under(id)),
      ]),
    )
    const [parent] = request.taskIds
    const children = request.promote
      ? rows
          .filter((row) => row.parentTaskId === parent && row.connector !== BOT_CHAT_CONNECTOR)
          .map((row) => row.id as string)
      : undefined
    const job: Job = {
      ...request,
      at: Date.now(),
      covers,
      under: request.taskIds.flatMap(under),
      ...(children ? { children } : {}),
      phase: "waiting",
      gone: [],
    }
    this.jobs.set(job.id, job)
    this.prune()
    this.publish()
    await this.save()
    this.start(job)
  }

  async undo(id: string): Promise<void> {
    const job = this.jobs.get(id)
    if (!job || job.remove)
      throw new Error("UNKNOWN_ARCHIVE: this archive is no longer known here; restore the session instead")
    if (job.undo && job.restored !== "failed") return
    job.undo = true
    job.restored = undefined
    job.settled = undefined
    job.problem = undefined
    this.publish()
    await this.save()
    this.start(job)
  }

  async seen(id: string): Promise<void> {
    const job = this.jobs.get(id)
    if (!job?.problem) return
    job.problem = undefined
    this.publish()
    await this.save()
  }

  async close(): Promise<void> {
    this.closed = true
    this.off()
    for (const timer of this.timers) clearTimeout(timer)
    await serialized(this.deps.path, async () => {})
  }

  private start(job: Job): void {
    if (this.running.has(job.id)) return
    this.running.add(job.id)
    void this.run(job)
      .catch((err) => logDaemonError("far-archive", err))
      .finally(() => {
        this.running.delete(job.id)
        if (this.closed) return
        if (job.undo && !job.restored) this.start(job)
        else this.settle()
      })
  }

  private async run(job: Job): Promise<void> {
    if (job.phase !== "done") {
      const outcome = await this.archive(job)
      if (this.closed) return
      const sent = job.phase === "sent"
      job.phase = "done"
      job.gone = outcome.gone
      if (!job.undo && (job.remove || outcome.refused.length + outcome.failed.length > 0))
        job.problem = this.problem(job, outcome)
      if (job.undo && sent) {
        const unsure = outcome.failed.filter((row) => row.code !== undefined && UNSURE.has(row.code))
        job.gone = [...outcome.gone, ...unsure.map(({ taskId }) => this.goneAs(job, taskId))]
      }
    }
    if (job.undo) {
      const failed = await this.restore(job)
      if (this.closed) return
      job.restored = failed.length > 0 ? "failed" : "ok"
      if (failed.length > 0) {
        job.problem = { ...this.problem(job, { refused: [], failed }), undo: true }
        job.settled = true
      }
    }
    if (job.gone.length === 0) job.settled = true
    this.settleLater(job)
    this.publish()
    await this.save()
  }

  private problem(job: Job, { refused, failed, left }: Omit<Outcome, "gone">): FarArchiveProblem {
    return {
      id: job.id,
      machine: job.machine,
      ...(job.promote ? { promote: true } : {}),
      ...(job.remove ? { remove: true, gone: job.gone.flatMap((row) => row.only) } : {}),
      ...(job.cascade ? { cascade: true } : {}),
      ...(left?.length ? { checkpointsLeft: left } : {}),
      refused,
      failed,
    }
  }

  private goneAs(job: Job, taskId: string): Gone {
    return { taskId, only: job.covers[taskId] ?? [taskId], ...(job.children?.length ? { adopt: job.children } : {}) }
  }

  private async archive(job: Job): Promise<Outcome> {
    const none: Outcome = { gone: [], refused: [], failed: [] }
    if (job.phase === "sent") return this.asked(job, job.taskIds)
    const checked = job.force || job.sure || job.remove ? { ...none, go: job.taskIds } : await this.check(job)
    if (this.closed || job.undo || checked.go.length === 0) return checked
    job.phase = "sent"
    await this.save()
    if (this.closed) return none
    const reply = await this.call(job.machine, job.remove ? "delete" : "archive", {
      "task-ids": checked.go.join(","),
      ...(job.force ? { force: true } : {}),
      ...(job.promote ? { "promote-children": true } : {}),
      ...(job.remove ? { wait: true } : {}),
      ...(job.cascade ? { cascade: true } : {}),
    })
    if (!reply.ok) {
      if (UNSURE.has(reply.error.code)) {
        const after = await this.asked(job, checked.go)
        return { gone: after.gone, refused: checked.refused, failed: after.failed }
      }
      const failed = checked.go.map((taskId) => ({ taskId, ...failureOf(reply) }))
      return { ...none, refused: checked.refused, failed }
    }
    const { results = [] } = reply.result as { results?: readonly Result[] }
    const left = results.flatMap((row) => row.checkpointsLeft ?? [])
    const out: Outcome = { gone: [], refused: [...checked.refused], failed: [], left }
    for (const taskId of checked.go) {
      const row = results.find((result) => result.taskId === taskId)
      if (job.remove && row && row.status !== "failed") out.gone.push(this.goneAs(job, taskId))
      else if (row?.status === "archived")
        out.gone.push({
          taskId,
          only: row.changed ?? job.covers[taskId] ?? [taskId],
          ...(row.promoted?.length ? { adopt: row.promoted } : {}),
        })
      else if (row?.code === "DIRTY_WORKTREE") out.refused.push({ taskId, rows: [], reason: row.error })
      else if (row?.code === "TASK_BUSY") out.refused.push({ taskId, rows: [] })
      else
        out.failed.push({ taskId, error: row?.error ?? "no answer for it", ...(row?.code ? { code: row.code } : {}) })
    }
    return out
  }

  private async check(job: Job): Promise<Pick<Outcome, "refused" | "failed" | "gone"> & { go: readonly string[] }> {
    const reply = await this.dryRun(job, job.taskIds)
    if ("error" in reply) {
      if (!TOO_OLD.has(reply.code ?? ""))
        return { gone: [], go: [], refused: [], failed: job.taskIds.map((taskId) => ({ taskId, ...reply })) }
      const status = this.latest().live.status ?? {}
      const live = (id: string) => Object.values(status[id]?.tabs ?? {}).some((tab) => tab.alive)
      const refused = job.taskIds.flatMap((taskId) => {
        const rows = (job.covers[taskId] ?? [taskId]).filter(live)
        return rows.length > 0
          ? [{ taskId, rows: rows.map((id) => ({ taskId: id, live: 1, blocked: "unknown" as const })) }]
          : []
      })
      return { gone: [], go: without(job.taskIds, refused), refused, failed: [] }
    }
    const known = new Set(job.under)
    const open = new Set(reply.rows.map((row) => row.taskId))
    const stops = reply.rows.filter((row) => row.blocked || row.lost)
    const asked = job.taskIds.filter((id) => open.has(id))
    const refused = asked.flatMap((taskId) => {
      const cover = new Set(job.covers[taskId] ?? [taskId])
      const rows = stops.filter((row) => cover.has(row.taskId) || !known.has(row.taskId))
      return rows.length > 0 ? [{ taskId, rows }] : []
    })
    return { gone: [], go: without(asked, refused), refused, failed: [] }
  }

  private async asked(job: Job, ids: readonly string[]): Promise<Outcome> {
    const until = Date.now() + (this.deps.askForMs ?? 30_000)
    let open: ReadonlySet<string> | null = null
    let last: Failure = { error: "", code: "MACHINE_NO_ANSWER" }
    for (;;) {
      const reply = await this.stillThere(job, ids)
      if ("error" in reply) last = reply
      else {
        open = reply.open
        if (!ids.some((id) => open?.has(id))) break
      }
      if (this.closed || Date.now() >= until) break
      await this.wait(this.deps.askGapMs ?? 3_000)
    }
    const gone = open ? ids.filter((id) => !open.has(id)) : []
    const failure = open
      ? { error: "the connection dropped before it was done", code: "NOT_ARCHIVED" }
      : { error: last.error, code: "MACHINE_NO_ANSWER" }
    return {
      gone: gone.map((id) => this.goneAs(job, id)),
      refused: [],
      failed: ids.filter((id) => !gone.includes(id)).map((taskId) => ({ taskId, ...failure })),
    }
  }

  private async stillThere(
    job: Job,
    ids: readonly string[],
  ): Promise<{ readonly open: ReadonlySet<string> } | Failure> {
    if (!job.remove) {
      const reply = await this.dryRun(job, ids)
      return "error" in reply ? reply : { open: new Set(reply.rows.map((row) => row.taskId)) }
    }
    const open = new Set<string>()
    for (const taskId of ids) {
      const reply = await this.call(job.machine, "get-task", { "task-id": taskId })
      if (!reply.ok && reply.error.code !== "TASK_NOT_FOUND") return failureOf(reply)
      if (reply.ok && !leaving((reply.result as { task: SerializedTask }).task)) open.add(taskId)
    }
    return { open }
  }

  private async restore(job: Job): Promise<Failed[]> {
    const done = await Promise.all(
      job.gone.map(async ({ taskId, only, adopt }): Promise<Failed[]> => {
        if (only.length === 0) return []
        const reply = await this.call(job.machine, "unarchive", {
          "task-id": taskId,
          only: only.join(","),
          ...(adopt?.length ? { adopt: adopt.join(",") } : {}),
        })
        if (reply.ok) return []
        if (UNSURE.has(reply.error.code)) {
          const now = await this.dryRun(job, [taskId])
          if (!("error" in now) && now.rows.some((row) => row.taskId === taskId)) return []
        }
        return [{ taskId, ...failureOf(reply) }]
      }),
    )
    return done.flat()
  }

  private async dryRun(
    job: Job,
    ids: readonly string[],
  ): Promise<{ readonly rows: readonly ArchivePreflightRow[] } | Failure> {
    const reply = await this.call(job.machine, "archive", { "task-ids": ids.join(","), "dry-run": true })
    if (!reply.ok) return failureOf(reply)
    return { rows: (reply.result as { tasks?: ArchivePreflightRow[] }).tasks ?? [] }
  }

  private async call(machine: string, verb: string, params: ApiParams): Promise<ApiEnvelope> {
    try {
      return await this.deps.call(machine, verb, params)
    } catch (err) {
      const code = (err as { code?: unknown } | null)?.code
      const message = err instanceof Error ? err.message : String(err)
      return { apiVersion: 1, ok: false, error: { message, code: typeof code === "string" ? code : "RPC_ERROR" } }
    }
  }

  private latest(): MachinesPayload {
    return this.deps.bus.latest("machines") ?? NO_MACHINES
  }

  private rows() {
    return this.latest().tasks
  }

  private touched(job: Job): readonly string[] {
    return job.phase === "done" ? job.gone.flatMap((row) => row.only) : Object.values(job.covers).flat()
  }

  private settle(): void {
    const rows = new Map(this.rows().map((row) => [row.id as string, row]))
    let changed = false
    for (const job of this.jobs.values()) {
      if (job.phase !== "done" || job.settled || this.running.has(job.id)) continue
      const agrees = this.touched(job).every((id) => {
        const row = rows.get(id)
        if (job.remove) return !row || (!row.origin?.stale && row.deletion?.phase === "error")
        return !row || (!row.origin?.stale && (row.archived === true) === !job.undo)
      })
      if (!agrees) continue
      job.settled = true
      changed = true
    }
    if (!changed) return
    this.publish()
    void this.save()
  }

  private settleLater(job: Job): void {
    if (job.settled) return
    void this.wait(this.deps.settleMs ?? 30_000).then(() => {
      if (this.closed || job.settled) return
      const ids = new Set(this.touched(job))
      if (this.rows().some((row) => ids.has(row.id) && (row.origin?.stale || leaving(row))))
        return this.settleLater(job)
      job.settled = true
      this.publish()
      void this.save()
    })
  }

  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.timers.delete(timer)
        resolve()
      }, ms)
      timer.unref?.()
      this.timers.add(timer)
    })
  }

  private publish(): void {
    if (this.closed) return
    const over: Record<string, boolean> = {}
    const gone: string[] = []
    const problems: FarArchiveProblem[] = []
    for (const job of this.jobs.values()) {
      if (job.problem) problems.push(job.problem)
      if (job.settled) continue
      if (job.remove) gone.push(...this.touched(job))
      else for (const id of this.touched(job)) over[id] = !job.undo
    }
    const archives = { over, ...(gone.length > 0 ? { gone } : {}), problems }
    const text = JSON.stringify(archives)
    if (text === this.shown) return
    this.shown = text
    this.deps.bus.publish("machines", { ...this.latest(), archives })
  }

  private prune(): void {
    const old = Date.now() - KEPT_MS
    const idle = [...this.jobs.values()].filter((job) => job.settled && !this.running.has(job.id))
    const extra = this.jobs.size - KEPT
    idle.forEach((job, i) => (i < extra || job.at < old) && this.jobs.delete(job.id))
  }

  private async save(): Promise<void> {
    if (this.closed) return
    const body = [...this.jobs.values()]
    await serialized(this.deps.path, () => writeJsonAtomic(this.deps.path, body, { mode: OWNER_ONLY_FILE_MODE }))
  }

  private read(): Job[] {
    try {
      const raw: unknown = JSON.parse(readFileSync(this.deps.path, "utf8"))
      return Array.isArray(raw) ? (raw as Job[]).filter((job) => typeof job?.id === "string" && job.covers) : []
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") logDaemonError("far-archive-read", err)
      return []
    }
  }
}

const without = (ids: readonly string[], refused: readonly Refused[]): readonly string[] =>
  ids.filter((id) => !refused.some((row) => row.taskId === id))
