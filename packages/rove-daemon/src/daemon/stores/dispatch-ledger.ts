import { readFileSync } from "node:fs"
import type { TaskActivityState } from "../contracts/contracts.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { serialized, writeJsonAtomic } from "../infra/json-file.ts"
import { OWNER_ONLY_FILE_MODE } from "../infra/owner-only.ts"
import type { DaemonEventBus } from "../runtime/event-bus.ts"
import { salvageUnreadable } from "./store-salvage.ts"

export type DispatchKind = "send" | "dispatch" | "add" | "routine"
export type DispatchStatus = "delivered" | "working" | "asking" | "done" | "failed"

export interface DispatchEnd {
  readonly taskId: string
  readonly tabId: string | null
}

export interface DispatchRow {
  readonly id: string
  readonly kind: DispatchKind
  readonly from: DispatchEnd | null
  readonly routine?: string
  readonly to: DispatchEnd
  readonly promptHead: string
  readonly at: number
  readonly status: DispatchStatus
  readonly statusAt: number
  readonly reason?: string
  readonly deliveryId?: string
}

export interface DispatchSnapshot {
  readonly rows: readonly DispatchRow[]
  readonly rev: number
}

export interface DispatchInput {
  readonly kind: DispatchKind
  readonly from: DispatchEnd | null
  readonly routine?: string
  readonly to: DispatchEnd
  readonly promptHead: string
  readonly delivered: boolean
  readonly reason?: string
  readonly deliveryId?: string
}

export const DISPATCH_PROMPT_HEAD_CHARS = 160
const KEEP_SETTLED = 40
const KEEP_OPEN = 100
const OPEN_TTL_MS = 6 * 60 * 60_000

const SETTLED: ReadonlySet<DispatchStatus> = new Set(["done", "failed"])

function next(status: DispatchStatus, state: TaskActivityState): DispatchStatus | undefined {
  if (state === "error" || state === "dead") return "failed"
  if (state === "running" && (status === "delivered" || status === "asking")) return "working"
  if (state === "permission_needed" && (status === "delivered" || status === "working")) return "asking"
  if ((state === "turn_complete" || state === "idle") && (status === "working" || status === "asking")) return "done"
  return undefined
}

export class DispatchLedger {
  private rows: DispatchRow[] = []
  private seq = 1
  private rev = 0
  private expiry: ReturnType<typeof setTimeout> | null = null
  private relayed: ReadonlySet<string> = new Set()
  private saved: Promise<void> = Promise.resolve()
  private readonly off: () => void
  private readonly now: () => number

  constructor(
    private readonly bus: Pick<DaemonEventBus, "publish" | "onPublish">,
    now?: () => number,
    private readonly path?: string,
  ) {
    this.now = now ?? Date.now
    this.restore()
    this.off = bus.onPublish((event) => {
      if (event.channel === "engine-state") this.take(event.payload)
      else if (event.channel === "machines") this.takeRelayed(event.payload)
    })
  }

  list(): DispatchSnapshot {
    return { rows: this.rows, rev: this.rev }
  }

  record(input: DispatchInput): DispatchRow {
    const at = this.now()
    const row: DispatchRow = {
      id: `x-${this.seq++}`,
      kind: input.kind,
      from: input.from,
      ...(input.routine ? { routine: input.routine } : {}),
      to: input.to,
      promptHead: input.promptHead.replace(/\s+/g, " ").trim().slice(0, DISPATCH_PROMPT_HEAD_CHARS),
      at,
      status: input.delivered ? "delivered" : "failed",
      statusAt: at,
      ...(input.reason ? { reason: input.reason } : {}),
      ...(input.deliveryId ? { deliveryId: input.deliveryId } : {}),
    }
    this.rows = [...this.rows, row]
    this.publish()
    return row
  }

  close(): Promise<void> {
    this.off()
    this.clearExpiry()
    return this.saved
  }

  private restore(): void {
    if (!this.path) return
    try {
      const raw = JSON.parse(readFileSync(this.path, "utf8")) as { rows?: unknown; seq?: unknown; rev?: unknown }
      this.rows = prune(Array.isArray(raw.rows) ? (raw.rows as DispatchRow[]) : [], this.now())
      this.seq = typeof raw.seq === "number" ? raw.seq : 1
      this.rev = typeof raw.rev === "number" ? raw.rev : 0
      this.bus.publish("dispatch.snapshot", this.list())
      this.scheduleExpiry()
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") salvageUnreadable(this.path, "dispatch-ledger-load", err)
    }
  }

  private persist(): void {
    const path = this.path
    if (!path) return
    const body = { version: 1, seq: this.seq, rev: this.rev, rows: this.rows }
    this.saved = serialized(path, () => writeJsonAtomic(path, body, { mode: OWNER_ONLY_FILE_MODE })).catch((err) =>
      logDaemonError("dispatch-ledger-save", err),
    )
  }

  private take(payload: unknown): void {
    const p = payload as { taskId?: unknown; tabId?: unknown; state?: unknown; at?: unknown }
    if (typeof p.taskId !== "string" || typeof p.state !== "string") return
    const tabId = typeof p.tabId === "string" && p.tabId ? p.tabId : null
    const at = typeof p.at === "number" ? p.at : this.now()
    let changed = false
    this.rows = this.rows.map((row) => {
      if (SETTLED.has(row.status) || row.to.taskId !== p.taskId || at < row.at) return row
      if (row.to.tabId !== null && tabId !== null && row.to.tabId !== tabId) return row
      const status = next(row.status, p.state as TaskActivityState)
      if (!status) return row
      changed = true
      return {
        ...row,
        to: row.to.tabId === null && tabId !== null ? { ...row.to, tabId } : row.to,
        status,
        statusAt: at,
        ...(status === "failed" ? { reason: p.state as string } : {}),
      }
    })
    if (changed) this.publish()
  }

  private takeRelayed(payload: unknown): void {
    const activity = (payload as { live?: { activity?: unknown } } | null)?.live?.activity
    if (!activity || typeof activity !== "object") return
    const seen = new Set<string>()
    for (const [taskId, reading] of Object.entries(activity)) {
      if (!reading || typeof reading !== "object") continue
      seen.add(taskId)
      this.take({ ...reading, taskId })
    }
    for (const taskId of this.relayed) if (!seen.has(taskId)) this.take({ taskId, state: "idle", at: this.now() })
    this.relayed = seen
  }

  private publish(): void {
    this.rows = prune(this.rows, this.now())
    this.rev += 1
    this.bus.publish("dispatch.snapshot", this.list())
    this.persist()
    this.scheduleExpiry()
  }

  private scheduleExpiry(): void {
    this.clearExpiry()
    const open = this.rows.filter((r) => !SETTLED.has(r.status))
    if (open.length === 0) return
    const due = Math.min(...open.map((r) => r.statusAt)) + OPEN_TTL_MS
    this.expiry = setTimeout(
      () => {
        this.expiry = null
        if (prune(this.rows, this.now()).length !== this.rows.length) this.publish()
        else this.scheduleExpiry()
      },
      Math.max(0, due - this.now()),
    )
    this.expiry.unref?.()
  }

  private clearExpiry(): void {
    if (this.expiry) clearTimeout(this.expiry)
    this.expiry = null
  }
}

function prune(rows: readonly DispatchRow[], now: number): DispatchRow[] {
  const open = rows.filter((r) => !SETTLED.has(r.status) && now - r.statusAt < OPEN_TTL_MS).slice(-KEEP_OPEN)
  const settled = rows.filter((r) => SETTLED.has(r.status)).slice(-KEEP_SETTLED)
  const keep = new Set([...open, ...settled])
  return rows.filter((r) => keep.has(r))
}
