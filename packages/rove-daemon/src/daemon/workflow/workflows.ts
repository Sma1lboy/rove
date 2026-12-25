import { randomUUID } from "node:crypto"
import { readFile, readdir } from "node:fs/promises"
import { join } from "node:path"
import type {
  WorkflowOrigin,
  WorkflowRun,
  WorkflowRunView,
  WorkflowStep,
  WorkflowStepView,
} from "../contracts/workflow-contracts.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { serialized } from "../infra/json-file.ts"
import { ensureOwnerOnlyDir } from "../infra/owner-only.ts"
import { isMissing } from "../infra/real-file.ts"
import { startTicker } from "../runtime/ticker.ts"
import type { WorkflowHost } from "./host.ts"
import { WorkflowRunner } from "./run.ts"
import { launches } from "./slots.ts"
import { maybeAgent } from "./steps.ts"
import { killLeftoverWorker } from "./worker-link.ts"

const RUN_ID = /^wf-[0-9a-f]{12}$/
const LISTED_RUNS = 20
const RESUMABLE = ["paused", "stopped", "failed"]

export interface StartWorkflow {
  readonly script: string
  readonly args: unknown
  readonly repo: string
  readonly cwd: string
  readonly origin?: WorkflowOrigin
}

function stepView(step: WorkflowStep, engine: string | undefined): WorkflowStepView {
  const agent = maybeAgent(step)
  return {
    step: step.key,
    kind: step.call.kind,
    status: step.status,
    label: step.label,
    phase: step.phase,
    engine: agent && (agent.engine ?? engine),
    model: agent?.model,
    machine: step.machine ?? agent?.machine,
    mode: agent?.mode,
    tree: agent?.tree,
    question: step.call.kind === "ask" ? step.call.ask.question : undefined,
    taskId: step.taskId,
    gateId: step.gateId,
    reason: step.note,
    superseded: step.superseded || undefined,
    result: step.value,
    startedAt: step.startedAt,
    endedAt: step.endedAt,
  }
}

export class Workflows {
  private readonly runners = new Map<string, WorkflowRunner>()
  private host: WorkflowHost | null = null
  private onRest: () => void = () => {}
  private stopTicker: () => Promise<void> = async () => {}

  constructor(private readonly dir: string) {}

  async start(host: WorkflowHost, onRest: () => void = () => {}): Promise<void> {
    await ensureOwnerOnlyDir(this.dir)
    for (const run of await this.readAll()) {
      if (run.workerPid !== undefined) killLeftoverWorker(run.workerPid, run.id)
      const runner = new WorkflowRunner(run, host, this.pathOf(run.id))
      runner.recover()
      if (!runner.isLive()) continue
      this.runners.set(run.id, runner)
      if (run.status === "running")
        await runner.start(false).catch((err) => logDaemonError(`workflow-start ${run.id}`, err))
    }
    this.host = host
    this.onRest = onRest
    this.stopTicker = startTicker({ name: "workflows", tickMs: host.timing.tickMs, run: () => this.tick() })
  }

  isActive(): boolean {
    return this.runners.size > 0
  }

  async run(input: StartWorkflow): Promise<WorkflowRunView> {
    const at = new Date().toISOString()
    const run: WorkflowRun = {
      version: 1,
      id: `wf-${randomUUID().replaceAll("-", "").slice(0, 12)}`,
      repo: input.repo,
      cwd: input.cwd,
      origin: input.origin,
      createdAt: at,
      updatedAt: at,
      status: "running",
      script: input.script,
      args: input.args,
      rev: 1,
      nextStep: 1,
      steps: [],
      clock: {},
      logs: [],
      notices: 0,
    }
    const runner = new WorkflowRunner(run, this.ready(), this.pathOf(run.id))
    this.runners.set(run.id, runner)
    try {
      await runner.start(true)
    } catch (err) {
      this.runners.delete(run.id)
      throw err
    }
    return this.view(runner, false)
  }

  async status(id: string): Promise<WorkflowRunView> {
    return this.view(await this.find(id), true)
  }

  async list(): Promise<WorkflowRunView[]> {
    const host = this.ready()
    const runs = (await this.readAll()).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, LISTED_RUNS)
    return runs.map((run) =>
      this.view(this.runners.get(run.id) ?? new WorkflowRunner(run, host, this.pathOf(run.id)), false),
    )
  }

  async stop(id: string, step?: string): Promise<WorkflowRunView> {
    const runner = await this.find(id)
    const { status } = runner.run
    if (step !== undefined) {
      if (status !== "running") throw new Error(`WORKFLOW_NOT_RUNNING: ${id} is ${status}`)
      if (!runner.stopStep(step)) throw new Error(`WORKFLOW_STEP_NOT_ACTIVE: ${id} has no active step ${step}`)
    } else if (status !== "done" && status !== "stopped" && status !== "stopping") {
      runner.stop()
      this.runners.set(id, runner)
    }
    return this.view(runner, true)
  }

  async resume(id: string, patch: { readonly script?: string; readonly args?: unknown }): Promise<WorkflowRunView> {
    const runner = await this.find(id)
    const { run } = runner
    if (!RESUMABLE.includes(run.status))
      throw new Error(`WORKFLOW_NOT_RESUMABLE: ${id} is ${run.status}; only ${RESUMABLE.join(", ")} runs resume`)
    const script = patch.script ?? run.script
    const args = patch.args === undefined ? run.args : patch.args
    if (script !== run.script || JSON.stringify(args) !== JSON.stringify(run.args)) run.rev += 1
    run.script = script
    run.args = args
    this.runners.set(id, runner)
    await runner.start(true)
    return this.view(runner, false)
  }

  async close(): Promise<void> {
    await this.stopTicker()
    await Promise.all([...this.runners.values()].map((runner) => runner.close()))
    this.runners.clear()
  }

  private tick(): void {
    for (const [id, runner] of this.runners) {
      runner.tick()
      if (!runner.isLive()) this.runners.delete(id)
    }
    if (this.runners.size === 0) this.onRest()
  }

  private ready(): WorkflowHost {
    if (!this.host) throw new Error("WORKFLOW_STARTING: the daemon is still starting; try again in a moment")
    return this.host
  }

  private pathOf(id: string): string {
    return join(this.dir, `${id}.json`)
  }

  private async find(id: string): Promise<WorkflowRunner> {
    const host = this.ready()
    const live = this.runners.get(id)
    if (live) return live
    const run = RUN_ID.test(id) ? await this.read(id) : null
    if (!run) throw new Error(`WORKFLOW_NOT_FOUND: no workflow run ${id}`)
    return this.runners.get(id) ?? new WorkflowRunner(run, host, this.pathOf(id))
  }

  private async read(id: string): Promise<WorkflowRun | null> {
    try {
      const path = this.pathOf(id)
      const run = JSON.parse(await serialized(path, () => readFile(path, "utf8"))) as WorkflowRun | null
      if (run?.version === 1 && Array.isArray(run.steps)) return run
      throw new Error(`${path} is not a workflow run this version can read`)
    } catch (err) {
      if (!isMissing(err)) logDaemonError("workflow-read", err)
      return null
    }
  }

  private async readAll(): Promise<WorkflowRun[]> {
    const ids = (await readdir(this.dir)).map((name) => name.replace(/\.json$/, "")).filter((id) => RUN_ID.test(id))
    const runs = await Promise.all(ids.map((id) => this.read(id)))
    return runs.filter((run): run is WorkflowRun => run !== null)
  }

  private view(runner: WorkflowRunner, full: boolean): WorkflowRunView {
    const { run } = runner
    return {
      runId: run.id,
      status: run.status,
      repo: run.repo,
      ...run.meta,
      phase: run.phase,
      reason: run.reason,
      result: run.result,
      agents: launches(run),
      limits: runner.effectiveLimits(),
      createdAt: run.createdAt,
      updatedAt: run.updatedAt,
      ...(full
        ? {
            output: run.output,
            logs: run.logs,
            steps: run.steps.filter((s) => s.call.kind !== "group").map((s) => stepView(s, run.origin?.engine)),
          }
        : {}),
    }
  }
}
