import {
  WORKFLOW_ASKS_MAX,
  WORKFLOW_CALLS_MAX,
  WORKFLOW_CLOCK_MAX,
  type WorkerMessage,
  type WorkflowLimits,
  type WorkflowRun,
  type WorkflowRunStatus,
  type WorkflowStep,
} from "../contracts/workflow-contracts.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { serialized, writeJsonAtomic } from "../infra/json-file.ts"
import { OWNER_ONLY_FILE_MODE } from "../infra/owner-only.ts"
import { checkQuestion, dropQuestion } from "./ask.ts"
import { isAfter } from "./call-path.ts"
import { type WorkflowHost, codeOf } from "./host.ts"
import { block, vetReplay } from "./replay-check.ts"
import { checkSession, haltSession, openFailed, openSession } from "./session.ts"
import { inFlight, isMoving, launches, nextToLaunch } from "./slots.ts"
import { type WorkerLink, startWorker } from "./worker-link.ts"
import { readWorkerMessage } from "./worker-message.ts"

const LOGS_MAX = 500
const LOG_TEXT_MAX = 2_000
const OUTPUT_MAX = 8_000
const RESULT_NOTICE_MAX = 8_000
const NOTICE_TRIES_MAX = 40

const textOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export class WorkflowRunner {
  private worker: WorkerLink | null = null
  private limits: WorkflowLimits | null = null
  private readonly seen = new Set<string>()
  private readonly busy = new Set<string>()
  private readonly waitUntil = new Map<string, number>()
  private idleFor = 0
  private quietFor = 0
  private unsaved = false
  private greeted = false
  private atLimit = false
  private closed = false

  constructor(
    readonly run: WorkflowRun,
    private readonly host: WorkflowHost,
    private readonly path: string,
  ) {}

  isLive(): boolean {
    const { status, notice, steps } = this.run
    return (
      status === "running" ||
      status === "stopping" ||
      notice !== undefined ||
      this.busy.size > 0 ||
      steps.some((step) => inFlight(step) || step.closeAt !== undefined)
    )
  }

  recover(): void {
    for (const step of this.run.steps)
      if (step.status === "launching") step.status = this.run.status === "running" ? "queued" : "stopping"
  }

  async start(manual: boolean): Promise<void> {
    const { run } = this
    this.seen.clear()
    this.limits = null
    this.greeted = false
    this.atLimit = false
    this.idleFor = 0
    this.quietFor = 0
    for (const step of run.steps) {
      if (!manual || step.superseded || (step.status !== "blocked" && step.status !== "stopped")) continue
      if (step.call.kind === "ask") {
        step.status = "asking"
        step.gateId = undefined
        step.turn += 1
      } else {
        step.status = "queued"
        step.again = true
        step.nudged = undefined
      }
    }
    run.status = "running"
    run.reason = undefined
    run.phase = undefined
    run.output = undefined
    run.notice = undefined
    run.logs = []
    await this.save()
    if (run.status !== "running" || this.closed) return
    const link = startWorker(this.host.workerArgv(run.id), run.cwd, {
      message: (message) => {
        if (this.worker !== link) return
        try {
          this.hear(readWorkerMessage(message))
        } catch (err) {
          this.end("failed", `the script process sent a message Rove cannot use: ${textOf(err)}`)
        }
      },
      output: (text) => {
        if (this.worker !== link) return
        run.output = `${run.output ?? ""}${text}`.slice(-OUTPUT_MAX)
        this.unsaved = true
      },
      gone: (why) => {
        if (this.worker === link) this.end("failed", `the script process stopped: ${why}`)
      },
    })
    this.worker = link
    run.workerPid = link.pid
  }

  stop(): void {
    this.endWorker()
    for (const step of this.run.steps)
      if (step.status === "queued" || (step.status === "blocked" && step.attempted)) this.halt(step)
    this.run.status = "stopping"
    this.run.notice = undefined
    this.saveSoon()
  }

  stopStep(name: string): boolean {
    const step = this.run.steps.find((s) => !s.superseded && (s.key === name || s.id === name))
    if (!step || step.status === "done" || step.status === "stopped") return false
    this.halt(step)
    this.saveSoon()
    return true
  }

  async close(): Promise<void> {
    this.closed = true
    this.endWorker()
    await serialized(this.path, async () => {})
  }

  tick(): void {
    const { run } = this
    const now = Date.now()
    for (const step of run.steps) {
      if (this.busy.has(step.id) || (this.waitUntil.get(step.id) ?? 0) > now) continue
      if (run.status === "stopping" && step.status === "running") step.status = "stopping"
      if (step.status === "stopping") this.work(step, () => this.haltNow(step))
      else if (step.status === "asking" && this.seen.has(step.id)) this.work(step, () => this.checkAsk(step))
      else if (step.status === "running" || (step.status === "blocked" && this.seen.has(step.id)))
        this.work(step, () => this.check(step))
      else if (step.closeAt !== undefined && step.closeAt <= now) this.closeEngine(step)
    }
    if (run.status === "running") {
      this.launchReady(now)
      this.watchForRest()
    } else if (run.status === "stopping" && !run.steps.some(inFlight)) this.end("stopped", "stopped on request")
    this.deliverNotice(now)
    if (this.unsaved) this.saveSoon()
  }

  effectiveLimits(): WorkflowLimits {
    const set = this.host.limits()
    if (!this.limits) return set
    return {
      parallel: Math.min(set.parallel, this.limits.parallel),
      agents: Math.min(set.agents, this.limits.agents),
    }
  }

  private hear(message: WorkerMessage): void {
    const { run } = this
    this.unsaved = true
    if (message.t === "ready") {
      if (this.greeted) throw new Error("it said ready twice")
      this.greeted = true
      const { script, args, clock } = run
      const link = this.worker
      this.save().then(
        () => link?.tell({ t: "init", script, args, clock, limits: this.host.limits() }),
        (err) => this.end("failed", textOf(err)),
      )
    } else if (message.t === "step") this.place(message)
    else if (message.t === "budget") this.limits = message.limits
    else if (message.t === "phase") run.phase = message.title.slice(0, LOG_TEXT_MAX)
    else if (message.t === "log") this.log(message.text)
    else if (message.t === "clock") {
      if (!(message.key in run.clock) && Object.keys(run.clock).length >= WORKFLOW_CLOCK_MAX)
        throw new RangeError(`more than ${WORKFLOW_CLOCK_MAX} clock values`)
      run.clock[message.key] = message.value
    } else if (message.t === "unclock") for (const key of message.keys) delete run.clock[key]
    else if (message.t === "failed") this.end("failed", message.error)
    else {
      run.result = message.result
      this.end("done")
    }
  }

  private place(message: Extract<WorkerMessage, { t: "step" }>): void {
    const { run } = this
    const { key, print, call, phase } = message
    this.idleFor = 0
    const known = run.steps.find((step) => step.key === key && !step.superseded)
    const full = call.kind === "agent" && (message.over || launches(run, print) >= this.effectiveLimits().agents)
    if (known && known.print === print && !known.stale) {
      known.rev = run.rev
      this.seen.add(known.id)
      if (known.status === "held" && !full) known.status = "queued"
      if (message.over && known.status === "queued" && !known.attempted) known.status = "held"
      if (message.over || known.status === "held") this.reachLimit()
      else if (known.status === "done") this.worker?.tell({ t: "settled", key, value: known.value ?? null })
      return
    }
    this.checkRoom(call.kind)
    for (const step of run.steps) {
      if (this.seen.has(step.id) || (!known && step.rev === run.rev)) continue
      if (isAfter(step.key, key)) step.stale = true
    }
    if (known) this.supersede(known)
    const step: WorkflowStep = {
      id: `s${run.nextStep}`,
      key,
      print,
      call,
      ...(phase === undefined ? {} : { phase }),
      startedAt: new Date().toISOString(),
      rev: run.rev,
      turn: 0,
      status: call.kind === "group" ? "done" : call.kind === "ask" ? "asking" : full ? "held" : "queued",
    }
    run.nextStep += 1
    run.steps.push(step)
    this.seen.add(step.id)
    if (step.status === "held") this.reachLimit()
    else this.worker?.tell({ t: "fresh", key })
  }

  private checkRoom(kind: WorkflowStep["call"]["kind"]): void {
    if (this.seen.size >= WORKFLOW_CALLS_MAX) throw new RangeError(`more than ${WORKFLOW_CALLS_MAX} workflow calls`)
    if (kind !== "ask") return
    const asked = this.run.steps.filter((step) => step.call.kind === "ask" && this.seen.has(step.id))
    if (asked.length >= WORKFLOW_ASKS_MAX) throw new RangeError(`more than ${WORKFLOW_ASKS_MAX} questions`)
  }

  private reachLimit(): void {
    this.atLimit = true
    this.endWorker()
  }

  private supersede(step: WorkflowStep): void {
    step.superseded = true
    if (step.status !== "done" && step.status !== "stopped") this.halt(step)
  }

  private halt(step: WorkflowStep): void {
    if (step.call.kind === "ask") dropQuestion(this.host, step)
    if (this.busy.has(step.id)) step.halt = true
    else step.status = step.attempted ? "stopping" : "stopped"
    step.note = "stopped on request"
  }

  private work(step: WorkflowStep, fn: () => Promise<void>): void {
    const before = JSON.stringify(step)
    this.busy.add(step.id)
    fn()
      .catch((err: unknown) => {
        if (step.status !== "stopping") return block(step, textOf(err))
        step.note = `still stopping: ${textOf(err)}`
        this.pause(step)
      })
      .finally(() => {
        this.busy.delete(step.id)
        if (step.halt && step.status !== "done" && step.status !== "stopped")
          step.status = step.attempted ? "stopping" : "stopped"
        step.halt = undefined
        if (JSON.stringify(step) !== before) this.saveSoon()
      })
  }

  private pause(step: WorkflowStep): void {
    this.waitUntil.set(step.id, Date.now() + this.host.timing.retryMs)
  }

  private launchReady(now: number): void {
    const limits = this.effectiveLimits()
    for (;;) {
      const step = nextToLaunch(this.run, this.seen, limits.parallel, now)
      if (!step) return
      const tried = step.attempted === true
      step.status = "launching"
      step.attempted = true
      const ctx = { run: this.run, host: this.host, save: () => this.save() }
      this.work(step, async () => {
        try {
          await this.save()
          const checked = await vetReplay(ctx, step)
          if (checked === "wait") return
          if (checked !== "start") return await this.settle(step, checked.value)
          await openSession(ctx, step, tried)
        } catch (err) {
          await openFailed(ctx, step, err)
        }
      })
    }
  }

  private async check(step: WorkflowStep): Promise<void> {
    if (step.machine) this.pause(step)
    const found = await checkSession({ run: this.run, host: this.host, save: () => this.save() }, step).catch((err) => {
      if (!step.machine) throw err
      step.note = `could not read ${step.machine}: ${textOf(err)}`
      return null
    })
    if (!found) return
    if (!step.machine) step.closeAt = Date.now() + this.host.timing.closeMs
    await this.settle(step, found.value)
  }

  private async checkAsk(step: WorkflowStep): Promise<void> {
    const found = await checkQuestion(this.run, this.host, step, (text) => this.log(text))
    if (found) await this.settle(step, found.value)
  }

  private async settle(step: WorkflowStep, value: unknown): Promise<void> {
    step.value = value
    step.status = "done"
    step.note = undefined
    step.endedAt = new Date().toISOString()
    await this.save()
    if (!step.superseded && this.seen.has(step.id)) this.worker?.tell({ t: "settled", key: step.key, value })
  }

  private async haltNow(step: WorkflowStep): Promise<void> {
    await haltSession({ run: this.run, host: this.host, save: () => this.save() }, step)
  }

  private closeEngine(step: WorkflowStep): void {
    const taskId = step.taskId
    if (!taskId) return
    if (this.host.engineBusy(taskId)) {
      step.closeAt = Date.now() + this.host.timing.closeMs
      return
    }
    step.closeAt = undefined
    this.unsaved = true
    this.host.stopEngine(taskId).catch((err) => logDaemonError("workflow-close-engine", err))
  }

  private watchForRest(): void {
    const { tickMs, idleMs, settleMs } = this.host.timing
    const open = this.run.steps.filter((s) => this.seen.has(s.id) && !s.superseded && s.status !== "done")
    this.idleFor = open.length === 0 && !this.atLimit ? this.idleFor + tickMs : 0
    if (this.idleFor >= idleMs) {
      this.end(
        "failed",
        `the script ran for ${Math.round(idleMs / 60_000)} minutes without starting or awaiting a step`,
      )
      return
    }
    const resting =
      (open.length > 0 || this.atLimit) && !this.run.steps.some((step) => isMoving(this.run, this.seen, step))
    this.quietFor = resting ? this.quietFor + tickMs : 0
    if (this.quietFor < settleMs) return
    const stuck = open.filter((step) => step.status === "blocked" || step.status === "stopped")
    const reasons = stuck.map((step) => `step ${step.key}: ${step.note ?? step.status}`)
    if (this.atLimit)
      reasons.push(
        `reached the limit of ${this.effectiveLimits().agents} agent() calls; raise workflow.maxAgents, or budget() in the script, then resume`,
      )
    this.end("paused", reasons.join("\n"))
  }

  private end(status: Exclude<WorkflowRunStatus, "running" | "stopping">, reason?: string): void {
    const { run } = this
    this.endWorker()
    run.status = status
    run.reason = reason
    for (const step of run.steps) {
      if (step.status === "asking") this.halt(step)
      else if (status === "done" && !this.seen.has(step.id) && !step.superseded && inFlight(step)) this.supersede(step)
    }
    if (status !== "stopped") this.notify(status)
    this.saveSoon()
  }

  private notify(status: string): void {
    const { run, host } = this
    if (!run.origin) return
    const body = status === "done" ? JSON.stringify(run.result, null, 2) : (run.reason ?? "")
    const more = `${host.apiCommand} workflow-status --run ${run.id}`
    const next = status === "done" ? more : `${more}\nContinue: ${host.apiCommand} workflow-resume --run ${run.id}`
    run.notices += 1
    run.notice = {
      text: `[ROVE WORKFLOW] ${run.id} ${status}.\n${body.slice(0, RESULT_NOTICE_MAX)}\nDetails: ${next}`,
      once: `workflow:${run.id}:notice:${run.notices}`,
      tries: 0,
    }
  }

  private deliverNotice(now: number): void {
    const { notice, origin } = this.run
    if (!notice || !origin || this.busy.has("notice") || (this.waitUntil.get("notice") ?? 0) > now) return
    this.busy.add("notice")
    notice.tries += 1
    const tab: Record<string, string> = notice.anyTab ? {} : { tab: origin.tabId }
    const params = { "task-id": origin.taskId, ...tab, prompt: notice.text, plain: true, queue: true }
    this.host
      .api("send", params, { once: notice.once })
      .then(
        () => true,
        (err: unknown) => {
          if (codeOf(err) === "UNCONFIRMED" || notice.tries >= NOTICE_TRIES_MAX) {
            logDaemonError("workflow-notice", err)
            return true
          }
          if (codeOf(err).startsWith("TAB_")) notice.anyTab = true
          this.waitUntil.set("notice", Date.now() + this.host.timing.retryMs)
          return false
        },
      )
      .then((over) => {
        this.busy.delete("notice")
        if (over && this.run.notice === notice) this.run.notice = undefined
        this.saveSoon()
      })
  }

  private log(text: string): void {
    this.run.logs.push(text.slice(0, LOG_TEXT_MAX))
    if (this.run.logs.length > LOGS_MAX) this.run.logs.shift()
    this.unsaved = true
  }

  private endWorker(): void {
    this.worker?.kill()
    this.worker = null
    this.run.workerPid = undefined
  }

  private saveSoon(): void {
    if (!this.closed) this.save().catch((err) => logDaemonError("workflow-save", err))
  }

  private save(): Promise<void> {
    this.unsaved = false
    this.run.updatedAt = new Date().toISOString()
    return serialized(this.path, async () => {
      if (this.closed) throw new Error("the daemon is stopping")
      await writeJsonAtomic(this.path, this.run, { mode: OWNER_ONLY_FILE_MODE })
    })
  }
}
