import { randomUUID } from "node:crypto"
import { homedir } from "node:os"
import { join } from "node:path"
import { isDeepStrictEqual } from "node:util"
import { ROVE_STATE_DIR_BASENAME, readRoveHomeDirEnv } from "../../compat-env.ts"
import {
  type Automation,
  type AutomationPatch,
  type AutomationRun,
  ROUTINE_PAUSE_AFTER_FAILURES,
  hasAutomationEventTrigger,
} from "../contracts/contracts.ts"
import type { Delivery } from "../contracts/delivery-contracts.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { serialized } from "../infra/json-file.ts"
import { cronAt } from "./automation-event-contracts.ts"
import { assertAutomationTargetOptions, mergeAutomationTargetOptions } from "./automation-target.ts"
import {
  MAX_RUNS_PER_AUTOMATION,
  nonEmptyString,
  pruneRuns,
  readAutomationsStoreFile,
  writeAutomationsStoreFile,
} from "./automations-store-codec.ts"
import { nextCronAfter } from "./cron.ts"

export { MAX_RUNS_PER_AUTOMATION, pruneRuns }

export function defaultAutomationsPath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "automations.json")
}

type Pins = Pick<Automation, "vendor" | "model" | "modelEffort">

function samePins(a: Pins, b: Pins): boolean {
  return a.vendor === b.vendor && a.model === b.model && a.modelEffort === b.modelEffort
}

const BOOKKEEPING: ReadonlySet<string> = new Set<keyof Automation>([
  "nextRunAt",
  "lastOccurrenceAt",
  "updatedAt",
  "engineRoute",
  "restartEngine",
  "sessionTaskId",
  "failureStreak",
])

export function sameRoutine(a: Automation, b: Automation): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof Automation>
  return [...keys].every((key) => BOOKKEEPING.has(key) || isDeepStrictEqual(a[key], b[key]))
}

export class AutomationsStore {
  private automations: Automation[] = []
  private runs: AutomationRun[] = []
  private readonly reserved = new Map<string, number>()
  private readonly openRuns = new Map<
    string,
    Pick<AutomationRun, "automationId" | "runNumber" | "scheduledFor" | "trigger">
  >()

  constructor(
    private readonly path: string,
    private readonly now = () => Date.now(),
  ) {}

  async init(): Promise<void> {
    await this.enqueue(async () => {
      const loaded = await readAutomationsStoreFile(this.path)
      this.automations = loaded.automations
      this.runs = loaded.runs
    })
  }

  list(): Automation[] {
    return [...this.automations]
  }

  get(id: string): Automation | undefined {
    return this.automations.find((a) => a.id === id)
  }

  runsFor(automationId: string, limit = MAX_RUNS_PER_AUTOMATION): AutomationRun[] {
    return this.runs
      .filter((run) => run.automationId === automationId)
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.runNumber - a.runNumber)
      .slice(0, limit)
  }

  hasEnabled(): boolean {
    return this.automations.some((a) => a.enabled)
  }

  async create(
    input: Omit<Automation, "id" | "nextRunAt" | "createdAt" | "updatedAt" | "enabled"> & { enabled?: boolean },
  ): Promise<Automation> {
    return await this.enqueue(async () => {
      assertAutomationTargetOptions(input)
      const schedule = nonEmptyString(input.schedule)
      const eventTriggers = input.eventTriggers?.length ? input.eventTriggers : undefined
      if (!schedule && !hasAutomationEventTrigger({ eventTriggers, webhook: input.webhook })) {
        throw new Error("a routine needs a schedule, an event trigger, or a webhook")
      }
      const nowMs = this.now()
      const iso = new Date(nowMs).toISOString()
      const envAllow = input.envAllow?.length ? [...input.envAllow] : undefined
      const { schedule: _s, eventTriggers: _e, envAllow: _a, scrubEnv: _sc, ...rest } = input
      const automation: Automation = {
        ...rest,
        id: randomUUID(),
        enabled: input.enabled !== false,
        ...(schedule ? { schedule, nextRunAt: new Date(nextCronAfter(schedule, nowMs)).toISOString() } : {}),
        ...(eventTriggers ? { eventTriggers } : {}),
        ...(input.scrubEnv === true ? { scrubEnv: true } : {}),
        ...(envAllow ? { envAllow } : {}),
        createdAt: iso,
        updatedAt: iso,
      }
      this.automations = [...this.automations, automation]
      await this.commit()
      return automation
    })
  }

  async update(id: string, patch: AutomationPatch): Promise<Automation | null> {
    return await this.enqueue(async () => {
      const index = this.automations.findIndex((a) => a.id === id)
      if (index === -1) return null
      const current = this.automations[index] as Automation
      const targetOptions = mergeAutomationTargetOptions(current, patch)
      assertAutomationTargetOptions(targetOptions)
      const repinned =
        current.sessionTaskId !== undefined &&
        targetOptions.sessionTaskId === current.sessionTaskId &&
        !samePins(current, targetOptions)
      const nowMs = this.now()
      const schedule = patch.schedule === null ? undefined : (patch.schedule ?? current.schedule)
      const eventTriggers =
        patch.eventTriggers === null
          ? undefined
          : patch.eventTriggers !== undefined
            ? patch.eventTriggers.length > 0
              ? patch.eventTriggers
              : undefined
            : current.eventTriggers
      const webhook = patch.webhook === null ? undefined : (patch.webhook ?? current.webhook)
      const envAllow =
        patch.envAllow === null
          ? undefined
          : patch.envAllow !== undefined
            ? patch.envAllow.length > 0
              ? [...patch.envAllow]
              : undefined
            : current.envAllow
      if (!schedule && !hasAutomationEventTrigger({ eventTriggers, webhook })) {
        throw new Error("a routine needs a schedule, an event trigger, or a webhook")
      }
      const reanchor =
        schedule !== undefined &&
        (patch.schedule !== undefined || (patch.enabled === true && !current.enabled) || !current.nextRunAt)
      const next: Automation = {
        ...current,
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.prompt !== undefined ? { prompt: patch.prompt } : {}),
        ...targetOptions,
        ...(patch.engineFallback !== undefined ? { engineFallback: patch.engineFallback ?? undefined } : {}),
        ...(patch.engineFallback !== undefined || !samePins(current, targetOptions) ? { engineRoute: undefined } : {}),
        ...(repinned && targetOptions.persistentSession ? { restartEngine: true } : {}),
        ...(!targetOptions.sessionTaskId || (repinned && !targetOptions.persistentSession)
          ? { sessionTaskId: undefined, restartEngine: undefined }
          : {}),
        ...(patch.enabled && !current.enabled ? { failureStreak: undefined } : {}),
        ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
        ...(patch.missedRunGraceMinutes !== undefined ? { missedRunGraceMinutes: patch.missedRunGraceMinutes } : {}),
        ...(schedule ? { schedule } : { schedule: undefined, nextRunAt: undefined }),
        ...(eventTriggers ? { eventTriggers } : { eventTriggers: undefined }),
        ...(patch.precheck === null
          ? { precheck: undefined }
          : patch.precheck !== undefined
            ? { precheck: patch.precheck }
            : {}),
        ...(patch.script === null ? { script: undefined } : patch.script !== undefined ? { script: patch.script } : {}),
        ...(patch.notify !== undefined ? { notify: patch.notify } : {}),
        ...(patch.tag ? { tag: patch.tag } : {}),
        ...(patch.scrubEnv !== undefined ? { scrubEnv: patch.scrubEnv } : {}),
        ...(envAllow ? { envAllow } : { envAllow: undefined }),
        ...(webhook ? { webhook } : { webhook: undefined }),
        ...(reanchor ? { nextRunAt: new Date(nextCronAfter(schedule, nowMs)).toISOString() } : {}),
        updatedAt: new Date(nowMs).toISOString(),
      }
      this.automations = this.automations.map((a, i) => (i === index ? next : a))
      await this.commit()
      return next
    })
  }

  async linkSessionTask(
    id: string,
    taskId: string,
    launchedWith: Pick<Automation, "vendor" | "model" | "modelEffort">,
  ): Promise<boolean> {
    return await this.enqueue(async () => {
      const index = this.automations.findIndex((a) => a.id === id)
      if (index === -1) return false
      const current = this.automations[index] as Automation
      if (!samePins(current, launchedWith)) return false
      const next: Automation = {
        ...current,
        restartEngine: undefined,
        sessionTaskId: taskId,
        updatedAt: new Date(this.now()).toISOString(),
      }
      this.automations = this.automations.map((a, i) => (i === index ? next : a))
      await this.commit()
      return true
    })
  }

  async delete(id: string): Promise<boolean> {
    return await this.enqueue(async () => {
      if (!this.automations.some((a) => a.id === id)) return false
      this.automations = this.automations.filter((a) => a.id !== id)
      await this.commit(new Set([id]))
      return true
    })
  }

  async advanceNextRun(id: string, afterMs: number, expectedNextRunAt?: string): Promise<Automation | null> {
    return await this.enqueue(async () => {
      const index = this.automations.findIndex((a) => a.id === id)
      if (index === -1) return null
      const current = this.automations[index] as Automation
      if (!current.schedule) return null
      if (expectedNextRunAt !== undefined && (!current.enabled || current.nextRunAt !== expectedNextRunAt)) return null
      const iso = new Date(afterMs).toISOString()
      let nextRunAt: string
      try {
        nextRunAt = new Date(nextCronAfter(current.schedule, afterMs)).toISOString()
      } catch (err) {
        logDaemonError("automations-advance", err)
        const disabled: Automation = { ...current, enabled: false, lastOccurrenceAt: iso, updatedAt: iso }
        this.automations = this.automations.map((a, i) => (i === index ? disabled : a))
        await this.commit()
        return disabled
      }
      const next: Automation = { ...current, nextRunAt, lastOccurrenceAt: iso, updatedAt: iso }
      this.automations = this.automations.map((a, i) => (i === index ? next : a))
      await this.commit()
      return next
    })
  }

  async rearm(id: string, scheduledFor: number): Promise<boolean> {
    return await this.enqueue(async () => {
      const current = this.get(id)
      if (!current?.enabled || !current.nextRunAt || Date.parse(current.nextRunAt) <= scheduledFor) return false
      const next: Automation = { ...current, nextRunAt: new Date(scheduledFor).toISOString() }
      this.automations = this.automations.map((a) => (a === current ? next : a))
      await this.commit()
      return true
    })
  }

  reserveRun(
    automationId: string,
    open?: { readonly scheduledFor: number; readonly trigger: AutomationRun["trigger"] },
  ): { id: string; runNumber: number } {
    const recorded = this.runs.reduce(
      (n, run) => (run.automationId === automationId ? Math.max(n, run.runNumber) : n),
      0,
    )
    const runNumber = Math.max(recorded, this.reserved.get(automationId) ?? 0) + 1
    this.reserved.set(automationId, runNumber)
    const id = randomUUID()
    if (open) {
      const scheduledFor = new Date(open.scheduledFor).toISOString()
      this.openRuns.set(id, { automationId, runNumber, scheduledFor, trigger: open.trigger })
    }
    return { id, runNumber }
  }

  async recordRun(
    input: Omit<AutomationRun, "id" | "runNumber">,
    reserved?: { id: string; runNumber: number },
    route?: Automation["engineRoute"],
  ): Promise<AutomationRun> {
    return await this.enqueue(async () => {
      const { id, runNumber } = reserved ?? this.reserveRun(input.automationId)
      const settled = this.getRun(id)
      if (settled) return settled
      this.closeRun(id)
      const run: AutomationRun = { ...input, id, runNumber }
      this.runs = [...this.runs, run]
      if (route) {
        if (run.status === "dispatch_failed" && !run.blocked)
          route.holds[route.active] = { until: this.now() + 3600000, reason: "startup" }
        this.automations = this.automations.map((a) => (a.id === input.automationId ? { ...a, engineRoute: route } : a))
      }
      await this.commit()
      return run
    })
  }

  closeRun(runId: string): void {
    this.openRuns.delete(runId)
  }

  openRunCount(): number {
    return this.openRuns.size
  }

  async cutOffOpenRuns(): Promise<void> {
    for (const [id, { runNumber, ...run }] of [...this.openRuns]) {
      await this.recordRun(
        {
          ...run,
          status: "dispatch_failed",
          at: new Date(this.now()).toISOString(),
          error: "cut off: the daemon stopped while this run was starting; its prompt may not have arrived",
        },
        { id, runNumber },
      )
    }
  }

  getRun(runId: string): AutomationRun | undefined {
    return this.runs.find((run) => run.id === runId)
  }

  async setRunResponse(runId: string, text: string): Promise<AutomationRun | null> {
    return await this.enqueue(async () => {
      const index = this.runs.findIndex((run) => run.id === runId)
      if (index === -1) return null
      const next: AutomationRun = {
        ...(this.runs[index] as AutomationRun),
        response: { text, at: new Date(this.now()).toISOString() },
      }
      this.runs = this.runs.map((run, i) => (i === index ? next : run))
      await this.commit()
      return next
    })
  }

  async settleRun(runId: string, delivery: Pick<Delivery, "status" | "report">): Promise<AutomationRun | null> {
    return await this.enqueue(async () => {
      const index = this.runs.findIndex((run) => run.id === runId)
      if (index === -1) return null
      const next: AutomationRun = {
        ...(this.runs[index] as AutomationRun),
        deliveryStatus: delivery.status,
        ...(delivery.report ? { response: { text: delivery.report.summary, at: delivery.report.at } } : {}),
      }
      this.runs = this.runs.map((run, i) => (i === index ? next : run))
      await this.commit()
      return next
    })
  }

  async holdQuota(run: AutomationRun, until: number) {
    await this.enqueue(async () => {
      const a = this.get(run.automationId)
      if (!a?.engineRoute || !run.engine) return
      const engineRoute = {
        ...a.engineRoute,
        holds: { ...a.engineRoute.holds, [run.engine]: { until, reason: "quota" as const } },
      }
      this.automations = this.automations.map((item) => (item === a ? { ...item, engineRoute } : item))
      await this.commit()
    })
  }

  async retryReminder(run: AutomationRun, reason: string, until: number | null): Promise<void> {
    await this.enqueue(async () => {
      const current = this.get(run.automationId)
      const previous = current?.failureStreak
      if (!current || run.trigger === "manual" || (previous && previous.runNumber >= run.runNumber)) return
      const schedule = cronAt(until === null ? this.now() + 3600000 : until + 60000)
      const again = new Date(nextCronAfter(schedule, this.now())).toISOString()
      const next: Automation = {
        ...current,
        failureStreak: {
          count: (previous?.count ?? 0) + 1,
          repeats: previous?.reason === reason ? previous.repeats + 1 : 1,
          reason,
          runNumber: run.runNumber,
          retryAt: again,
        },
        ...(until !== null || !previous ? { schedule, nextRunAt: again } : {}),
      }
      this.automations = this.automations.map((a) => (a === current ? next : a))
      await this.commit()
    })
  }

  async recordResult(run: AutomationRun, reason?: string) {
    return await this.enqueue(async () => {
      const current = this.get(run.automationId)
      if (!current) return
      const previous = current.failureStreak
      if (previous && (previous.runNumber > run.runNumber || (reason && previous.runNumber === run.runNumber))) return
      if (!reason && !previous) return { automation: current, paused: false }
      const count = (previous?.count ?? 0) + 1
      const repeats = previous && previous.reason === reason ? previous.repeats + 1 : 1
      const now = this.now()
      const paused = !!reason && current.enabled && count >= ROUTINE_PAUSE_AFTER_FAILURES
      const delay = count === 1 ? 5 : count === 2 ? 15 : 60
      const retry = Math.floor(now / 60000) * 60000 + delay * 60000
      const byHand = !!reason && run.trigger === "manual"
      const retryAt = byHand ? (previous?.retryAt ?? new Date(now).toISOString()) : new Date(retry).toISOString()
      const failureStreak = reason ? { count, repeats, reason, runNumber: run.runNumber, retryAt } : undefined
      const due = !reason && Date.parse(current.nextRunAt ?? "") <= now
      const next: Automation = {
        ...current,
        failureStreak,
        enabled: current.enabled && !paused,
        ...(current.schedule && !byHand && !due
          ? { nextRunAt: new Date(nextCronAfter(current.schedule, reason ? retry - 1 : now)).toISOString() }
          : {}),
      }
      this.automations = this.automations.map((a) => (a === current ? next : a))
      await this.commit()
      return { automation: next, paused }
    })
  }

  async markSessionCompacted(taskId: string, tabId: string | null): Promise<void> {
    await this.enqueue(async () => {
      const target = this.runs
        .filter(
          (r) =>
            r.taskId === taskId &&
            (r.status === "dispatched" || r.status === "revived") &&
            (tabId === null || !r.tabId || r.tabId === tabId),
        )
        .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.runNumber - a.runNumber)[0]
      if (!target || target.compactedAt) return
      const at = new Date(this.now()).toISOString()
      this.runs = this.runs.map((r) => (r === target ? { ...r, compactedAt: at } : r))
      await this.commit()
    })
  }

  private async commit(deletedAutomationIds?: ReadonlySet<string>): Promise<void> {
    this.runs = pruneRuns(this.runs, deletedAutomationIds)
    await writeAutomationsStoreFile(this.path, this.automations, this.runs)
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    return serialized(this.path, operation)
  }
}
