import { readFile } from "node:fs/promises"
import {
  DELIVERY_OUTCOMES,
  DELIVERY_PROMPT_HEAD_CHARS,
  type Delivery,
  type DeliveryMissingCause,
  type DeliveryReport,
  type DeliverySource,
  MAX_DELIVERIES_PER_TASK,
} from "../contracts/delivery-contracts.ts"
import { type SkipVerdict, parseSkipVerdict } from "../contracts/runnability-contracts.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { serialized, writeJsonAtomic } from "../infra/json-file.ts"
import { InflightClaims } from "./inflight-claims.ts"
import { salvageUnreadable } from "./store-salvage.ts"

interface DeliveriesFile {
  readonly version: 1
  readonly nextId: number
  readonly deliveries: Delivery[]
}

export interface ArmDeliveryInput {
  readonly taskId: string
  readonly tabId: string | null
  readonly source: DeliverySource
  readonly promptHead: string
  readonly automationRunId?: string
  readonly gateId?: string
  readonly from?: Delivery["from"]
}

const SOURCES: readonly string[] = ["routine", "send", "gate-answer"]
const STATUSES: readonly string[] = ["awaiting", "reported", "missing", "skipped", "quiet"]
const CAUSES: readonly string[] = [
  "turn-complete",
  "turn-failed",
  "engine-dead",
  "stalled",
  "interrupted",
  "session-end",
  "rate-limited",
  "transient-failure",
]

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined
}

function idNumber(id: string): number {
  return Number(id.slice(2))
}

function normalizeReport(value: unknown): DeliveryReport | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const raw = value as Partial<DeliveryReport>
  const at = str(raw.at)
  if (!DELIVERY_OUTCOMES.includes(raw.outcome as DeliveryReport["outcome"]) || typeof raw.summary !== "string" || !at)
    return undefined
  return {
    outcome: raw.outcome as DeliveryReport["outcome"],
    summary: raw.summary,
    evidence: Array.isArray(raw.evidence) ? raw.evidence.filter((e): e is string => typeof e === "string") : [],
    ...(str(raw.next) ? { next: raw.next } : {}),
    at,
  }
}

function normalizeDelivery(value: unknown): Delivery | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const raw = value as Partial<Delivery>
  const id = str(raw.id)
  const taskId = str(raw.taskId)
  const at = str(raw.at)
  if (!id || !/^d-\d+$/.test(id) || !taskId || !at) return null
  if (!SOURCES.includes(raw.source as string) || !STATUSES.includes(raw.status as string)) return null
  const report = normalizeReport(raw.report)
  const fromTaskId = str(raw.from?.taskId)
  const fromTabId = str(raw.from?.tabId)
  const skipped = parseSkipVerdict(raw.skipped)
  const missingAt = str(raw.missing?.at)
  const missing =
    raw.missing && CAUSES.includes(raw.missing.cause) && missingAt
      ? {
          cause: raw.missing.cause,
          ...(str(raw.missing.note) ? { note: raw.missing.note } : {}),
          at: missingAt,
        }
      : undefined
  return {
    id,
    taskId,
    tabId: str(raw.tabId) ?? null,
    source: raw.source as Delivery["source"],
    ...(str(raw.automationRunId) ? { automationRunId: raw.automationRunId } : {}),
    ...(str(raw.gateId) ? { gateId: raw.gateId } : {}),
    ...(fromTaskId && fromTabId ? { from: { taskId: fromTaskId, tabId: fromTabId } } : {}),
    promptHead: typeof raw.promptHead === "string" ? raw.promptHead : "",
    at,
    status: raw.status as Delivery["status"],
    ...(str(raw.turnStartedAt) ? { turnStartedAt: raw.turnStartedAt } : {}),
    ...(str(raw.turnEndedAt) ? { turnEndedAt: raw.turnEndedAt } : {}),
    ...(missing ? { missing } : {}),
    ...(report ? { report } : {}),
    ...(str(raw.dismissedAt) ? { dismissedAt: raw.dismissedAt } : {}),
    ...(skipped ? { skipped } : {}),
    ...(typeof raw.repeats === "number" && raw.repeats > 1 ? { repeats: raw.repeats } : {}),
  }
}

async function readStore(path: string): Promise<{ deliveries: Delivery[]; nextId: number }> {
  try {
    const parsed = JSON.parse(await readFile(path, "utf8")) as Partial<DeliveriesFile> | null
    if (!Array.isArray(parsed?.deliveries)) throw new Error("not a list of deliveries")
    const deliveries = parsed.deliveries.map(normalizeDelivery).filter((d): d is Delivery => d !== null)
    const floor = deliveries.reduce((n, d) => Math.max(n, idNumber(d.id) + 1), 1)
    const stored = typeof parsed.nextId === "number" && Number.isFinite(parsed.nextId) ? parsed.nextId : 1
    return { deliveries, nextId: Math.max(floor, stored) }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code === "ENOENT" || code === "ENOTDIR") return { deliveries: [], nextId: 1 }
    if (code !== undefined) throw err
    salvageUnreadable(path, "deliveries-load", err)
    return { deliveries: [], nextId: 1 }
  }
}

function compareNewestFirst(a: Delivery, b: Delivery): number {
  return Date.parse(b.at) - Date.parse(a.at) || idNumber(b.id) - idNumber(a.id)
}

function lastTouched(d: Delivery): number {
  return Math.max(...[d.at, d.turnEndedAt, d.report?.at].map((at) => (at ? Date.parse(at) : 0)))
}

function prune(deliveries: readonly Delivery[]): Delivery[] {
  const seen = new Map<string, number>()
  const keep = new Set<string>()
  for (const d of [...deliveries].sort(compareNewestFirst)) {
    const n = (seen.get(d.taskId) ?? 0) + 1
    seen.set(d.taskId, n)
    if (n <= MAX_DELIVERIES_PER_TASK) keep.add(d.id)
  }
  return deliveries.filter((d) => keep.has(d.id))
}

function onTab(d: Delivery, taskId: string, tabId: string | null): boolean {
  return d.taskId === taskId && (tabId === null || d.tabId === null || d.tabId === tabId)
}

export class DeliveriesStore {
  private deliveries: Delivery[] = []
  private nextId = 1
  private loaded = false
  readonly claims = new InflightClaims(() => this.now())

  constructor(
    private readonly path: string,
    private readonly now = () => Date.now(),
  ) {}

  async init(): Promise<void> {
    await this.enqueue(async () => {
      const stored = await readStore(this.path)
      this.deliveries = stored.deliveries
      this.nextId = stored.nextId
      this.loaded = true
    })
  }

  get(id: string): Delivery | undefined {
    return this.deliveries.find((d) => d.id === id)
  }

  listForTask(taskId: string, limit = MAX_DELIVERIES_PER_TASK): Delivery[] {
    return this.deliveries
      .filter((d) => d.taskId === taskId)
      .sort(compareNewestFirst)
      .slice(0, limit)
  }

  recent(q: { readonly taskId?: string; readonly sinceDays?: number; readonly limit: number }): {
    deliveries: Delivery[]
    total: number
    truncated: boolean
  } {
    const since = q.sinceDays === undefined ? undefined : this.now() - q.sinceDays * 24 * 60 * 60_000
    const found = this.deliveries
      .filter((d) => q.taskId === undefined || d.taskId === q.taskId)
      .map((d) => ({ d, touched: lastTouched(d) }))
      .filter((row) => since === undefined || row.touched >= since)
      .sort((a, b) => b.touched - a.touched || idNumber(b.d.id) - idNumber(a.d.id))
    return {
      deliveries: found.slice(0, q.limit).map((row) => row.d),
      total: found.length,
      truncated: found.length > q.limit,
    }
  }

  awaitingOn(taskId: string, tabId: string | null, exact = false): Delivery[] {
    return this.deliveries
      .filter((d) => d.status === "awaiting" && onTab(d, taskId, tabId) && (!exact || d.tabId === tabId))
      .sort((a, b) => -compareNewestFirst(a, b))
  }

  awaitingFor(taskId: string, tabId: string | null): Delivery | undefined {
    return this.awaitingOn(taskId, tabId).at(-1)
  }

  allAwaiting(): Delivery[] {
    return this.deliveries.filter((d) => d.status === "awaiting")
  }

  async arm(input: ArmDeliveryInput): Promise<Delivery> {
    return await this.mutate((list, nextId) => {
      const delivery: Delivery = {
        id: `d-${nextId}`,
        taskId: input.taskId,
        tabId: input.tabId,
        source: input.source,
        ...(input.automationRunId ? { automationRunId: input.automationRunId } : {}),
        ...(input.gateId ? { gateId: input.gateId } : {}),
        ...(input.from ? { from: input.from } : {}),
        promptHead: input.promptHead.slice(0, DELIVERY_PROMPT_HEAD_CHARS),
        at: new Date(this.now()).toISOString(),
        status: "awaiting",
      }
      return { list: [...list, delivery], result: delivery, nextId: nextId + 1 }
    })
  }

  async cancel(id: string): Promise<boolean> {
    return await this.mutate((list) => {
      const found = list.find((d) => d.id === id && d.status === "awaiting")
      return { list: found ? list.filter((d) => d !== found) : list, result: found !== undefined }
    })
  }

  async setTab(id: string, tabId: string): Promise<Delivery | undefined> {
    return await this.patch(id, (d) => (d.tabId === tabId ? d : { ...d, tabId }))
  }

  async recordSkipped(input: {
    readonly taskId: string
    readonly tabId: string | null
    readonly source: DeliverySource
    readonly promptHead: string
    readonly skipped: SkipVerdict
  }): Promise<Delivery> {
    return await this.mutate((list, nextId) => {
      const at = new Date(this.now()).toISOString()
      const last = list.filter((d) => d.taskId === input.taskId).sort(compareNewestFirst)[0]
      if (last?.status === "skipped" && last.tabId === input.tabId && last.skipped?.reason === input.skipped.reason) {
        const repeated: Delivery = { ...last, at, skipped: input.skipped, repeats: (last.repeats ?? 1) + 1 }
        return { list: list.map((d) => (d === last ? repeated : d)), result: repeated }
      }
      const delivery: Delivery = {
        id: `d-${nextId}`,
        taskId: input.taskId,
        tabId: input.tabId,
        source: input.source,
        promptHead: input.promptHead.slice(0, DELIVERY_PROMPT_HEAD_CHARS),
        at,
        status: "skipped",
        skipped: input.skipped,
      }
      return { list: [...list, delivery], result: delivery, nextId: nextId + 1 }
    })
  }

  async dismiss(id: string): Promise<Delivery | undefined> {
    const current = this.get(id)
    if (current?.status !== "missing" || current.dismissedAt) return current
    const dismissedAt = new Date(this.now()).toISOString()
    return await this.patch(id, (d) => ({ ...d, dismissedAt }))
  }

  async noteTurnStart(taskId: string, tabId: string | null): Promise<void> {
    const target = this.awaitingOn(taskId, tabId).find((d) => !d.turnStartedAt)
    if (!target) return
    await this.patch(target.id, (d) => ({ ...d, turnStartedAt: new Date(this.now()).toISOString() }))
  }

  async markMissing(id: string, cause: DeliveryMissingCause, note?: string): Promise<Delivery | undefined> {
    const current = this.get(id)
    if (current?.status !== "awaiting") return undefined
    const at = new Date(this.now()).toISOString()
    return await this.patch(id, (d) => ({
      ...d,
      status: "missing",
      missing: { cause, ...(note ? { note } : {}), at },
      turnEndedAt: at,
    }))
  }

  async markQuiet(id: string): Promise<Delivery | undefined> {
    if (this.get(id)?.status !== "awaiting") return undefined
    const at = new Date(this.now()).toISOString()
    return await this.patch(id, (d) => ({ ...d, status: "quiet", turnEndedAt: at }))
  }

  async endReportedTurns(taskId: string, tabId: string | null): Promise<Delivery[]> {
    return await this.mutate((list) => {
      const at = new Date(this.now()).toISOString()
      const ended: Delivery[] = []
      const next = list.map((d) => {
        if (d.status !== "reported" || !d.turnStartedAt || d.turnEndedAt || !onTab(d, taskId, tabId)) return d
        const stamped = { ...d, turnEndedAt: at }
        ended.push(stamped)
        return stamped
      })
      return { list: ended.length > 0 ? next : list, result: ended }
    })
  }

  async setReport(
    id: string,
    report: Omit<DeliveryReport, "at">,
  ): Promise<{ delivery: Delivery; wasMissing: boolean } | undefined> {
    const before = this.get(id)
    if (!before) return undefined
    const at = new Date(this.now()).toISOString()
    const delivery = await this.patch(id, ({ missing: _gone, ...d }) => ({
      ...d,
      status: "reported",
      report: { ...report, at },
    }))
    return delivery ? { delivery, wasMissing: before.status === "missing" } : undefined
  }

  async deleteTask(taskId: string): Promise<void> {
    await this.mutate((list) => {
      const next = list.filter((d) => d.taskId !== taskId)
      return { list: next.length === list.length ? list : next, result: undefined }
    })
  }

  async deleteTaskBestEffort(taskId: string): Promise<void> {
    await this.deleteTask(taskId).catch((err) => logDaemonError("deliveries-task-delete", err))
  }

  private async patch(id: string, fn: (d: Delivery) => Delivery): Promise<Delivery | undefined> {
    return await this.mutate((list) => {
      const index = list.findIndex((d) => d.id === id)
      if (index === -1) return { list, result: undefined }
      const updated = fn(list[index] as Delivery)
      return { list: list.map((d, i) => (i === index ? updated : d)), result: updated }
    })
  }

  private async mutate<T>(
    fn: (list: readonly Delivery[], nextId: number) => { list: readonly Delivery[]; result: T; nextId?: number },
  ): Promise<T> {
    return await this.enqueue(async () => {
      if (!this.loaded) throw new Error(`deliveries never loaded (${this.path}) — refusing to overwrite it`)
      const out = fn(this.deliveries, this.nextId)
      if (out.list === this.deliveries && out.nextId === undefined) return out.result
      const next = prune(out.list)
      const nextId = out.nextId ?? this.nextId
      const body: DeliveriesFile = { version: 1, nextId, deliveries: next }
      await writeJsonAtomic(this.path, body)
      this.deliveries = next
      this.nextId = nextId
      return out.result
    })
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    return serialized(this.path, operation)
  }
}
