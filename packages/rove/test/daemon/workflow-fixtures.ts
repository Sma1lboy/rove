import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { resolveRoveSpawn } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import type {
  DeliveryMissingCause,
  DeliveryOutcome,
} from "@sma1lboy/rove-daemon/daemon/contracts/delivery-contracts.ts"
import type {
  WorkflowRunStatus,
  WorkflowRunView,
  WorkflowStepView,
} from "@sma1lboy/rove-daemon/daemon/contracts/workflow-contracts.ts"
import { DeliveriesStore } from "@sma1lboy/rove-daemon/daemon/stores/deliveries-store.ts"
import { GatesStore } from "@sma1lboy/rove-daemon/daemon/stores/gates-store.ts"
import type { KnownPr, WorkflowHost } from "@sma1lboy/rove-daemon/daemon/workflow/host.ts"
import { Workflows } from "@sma1lboy/rove-daemon/daemon/workflow/workflows.ts"
import { expect } from "vitest"
import { waitFor } from "./harness.ts"

export const ORIGIN = { taskId: "caller", tabId: "tab-1", engine: "claude" }
const PATIENCE_MS = 20_000

type Params = Readonly<Record<string, string | boolean>>

export interface Turn {
  readonly verb: "add" | "send"
  readonly taskId: string
  readonly deliveryId: string
  readonly engine: string
  readonly prompt: string
  readonly params: Params
  answered: boolean
}

export interface Reply {
  readonly outcome?: DeliveryOutcome
  readonly summary: string
  readonly evidence?: readonly string[]
}

export class WorkflowWorld {
  readonly dir = mkdtempSync(join(tmpdir(), "rove-workflow-"))
  readonly turns: Turn[] = []
  readonly notices: string[] = []
  readonly stoppedEngines: string[] = []
  readonly limits = { parallel: 4, agents: 100 }
  readonly dirty = new Set<string>()
  readonly prs = new Map<string, readonly KnownPr[]>()
  readonly removed = new Set<string>()
  readonly timing = { tickMs: 15, idleMs: 60_000, settleMs: 60, retryMs: 30, closeMs: 60_000 }
  answer: ((turn: Turn) => Reply | undefined) | undefined
  beforeAdd: ((params: Params) => void) | undefined
  loseNextReply = false
  failNotice: string | undefined
  workflows!: Workflows
  private readonly runs = join(this.dir, "runs")
  private readonly tasks = new Map<string, { groupId: string; engine: string; tree: string; writes: boolean }>()
  private readonly heads = new Map<string, string>()
  private commits = 0
  private readonly sent = new Set<string>()
  private deliveries!: DeliveriesStore
  gates!: GatesStore

  async open(): Promise<this> {
    this.deliveries = new DeliveriesStore(join(this.dir, "deliveries.json"))
    this.gates = new GatesStore(join(this.dir, "gates.json"))
    await Promise.all([this.deliveries.init(), this.gates.init()])
    this.workflows = new Workflows(this.runs)
    await this.workflows.start(this.host())
    return this
  }

  async restartAsAfterKill(): Promise<void> {
    const files = readdirSync(this.runs)
      .filter((name) => name.endsWith(".json"))
      .map((name) => join(this.runs, name))
    const saved = files.map((file) => [file, readFileSync(file, "utf8")] as const)
    await this.workflows.close()
    for (const [file, text] of saved) writeFileSync(file, text)
    await this.open()
  }

  async dispose(): Promise<void> {
    await this.workflows.close()
    rmSync(this.dir, { recursive: true, force: true })
  }

  async run(script: string, args: unknown = null): Promise<string> {
    const view = await this.workflows.run({ script, args, repo: this.dir, cwd: this.dir, origin: ORIGIN })
    return view.runId
  }

  async until(cond: () => boolean): Promise<void> {
    expect(await waitFor(cond, PATIENCE_MS)).toBe(true)
  }

  async reaches(id: string, status: WorkflowRunStatus): Promise<WorkflowRunView> {
    const view = await this.watch(id, (now) => now.status === status)
    expect({ status: view.status, reason: view.reason, output: view.output }).toMatchObject({ status })
    return view
  }

  async logs(id: string): Promise<readonly string[]> {
    const { logs = [] } = await this.watch(id, (now) => (now.logs ?? []).length > 0)
    expect(logs).not.toEqual([])
    return logs
  }

  async shows(id: string, enough: (view: WorkflowRunView) => boolean): Promise<WorkflowRunView> {
    const view = await this.watch(id, enough)
    expect(enough(view), JSON.stringify(view, null, 2)).toBe(true)
    return view
  }

  private async watch(id: string, enough: (view: WorkflowRunView) => boolean): Promise<WorkflowRunView> {
    const deadline = Date.now() + PATIENCE_MS
    let view = await this.workflows.status(id)
    while (!enough(view) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10))
      view = await this.workflows.status(id)
    }
    return view
  }

  async turn(n: number): Promise<Turn> {
    await this.until(() => this.turns.length >= n)
    return this.turns[n - 1] as Turn
  }

  async reply(turn: Turn, { outcome = "done", summary, evidence = [] }: Reply): Promise<void> {
    turn.answered = true
    if (outcome === "done" && this.tasks.get(turn.taskId)?.writes) this.commit(turn.taskId)
    await this.deliveries.setReport(turn.deliveryId, { outcome, summary, evidence })
  }

  commit(taskId: string): string {
    this.commits += 1
    const head = `abc${String(this.commits).padStart(5, "0")}`
    this.heads.set(this.treeOf(taskId), head)
    return head
  }

  async loseReport(turn: Turn, cause: DeliveryMissingCause = "engine-dead"): Promise<void> {
    await this.deliveries.markMissing(turn.deliveryId, cause)
  }

  private treeOf(taskId: string): string {
    return this.tasks.get(taskId)?.tree ?? taskId
  }

  unanswered(): readonly Turn[] {
    return this.turns.filter((turn) => !turn.answered)
  }

  private async start(verb: "add" | "send", taskId: string, params: Params): Promise<Turn> {
    const prompt = String(params.prompt)
    const delivery = await this.deliveries.arm({ taskId, tabId: "tab-1", source: "send", promptHead: prompt })
    const engine = this.tasks.get(taskId)?.engine ?? ""
    const turn: Turn = { verb, taskId, deliveryId: delivery.id, engine, prompt, params, answered: false }
    this.turns.push(turn)
    const reply = this.answer?.(turn)
    if (reply) await this.reply(turn, reply)
    return turn
  }

  private host(): WorkflowHost {
    return {
      timing: this.timing,
      gates: this.gates,
      apiCommand: "rove api",
      api: async (verb, params, route) => {
        if (verb === "interrupt") return {}
        if (verb === "send" && params["task-id"] === ORIGIN.taskId) {
          this.notices.push(String(params.prompt))
          if (this.failNotice) throw Object.assign(new Error(this.failNotice), { code: this.failNotice })
          return {}
        }
        if (verb === "send") {
          if (route?.once && this.sent.has(route.once)) throw new Error(`sent twice: ${route.once}`)
          if (route?.once) this.sent.add(route.once)
          const turn = await this.start("send", String(params["task-id"]), params)
          return { taskId: turn.taskId, deliveryId: turn.deliveryId }
        }
        if (verb !== "add") throw new Error(`unexpected verb ${verb}`)
        this.beforeAdd?.(params)
        const taskId = `task-${this.tasks.size + 1}`
        this.tasks.set(taskId, {
          groupId: String(params["group-id"]),
          engine: String(params.command),
          tree: params["no-worktree"] ? this.treeOf(String(params.parent)) : taskId,
          writes: String(params.prompt).includes("Commit your work"),
        })
        const turn = await this.start("add", taskId, params)
        if (this.loseNextReply) {
          this.loseNextReply = false
          return new Promise<never>(() => {})
        }
        return { taskId, deliveryId: turn.deliveryId }
      },
      deliveries: async (taskId) => this.deliveries.listForTask(taskId),
      findTask: async (groupId) => [...this.tasks].find(([, task]) => task.groupId === groupId)?.[0],
      pullRequests: async (taskId) => this.prs.get(taskId) ?? [],
      facts: async (taskId) => ({
        head: this.removed.has(this.treeOf(taskId)) ? null : (this.heads.get(this.treeOf(taskId)) ?? "abc00000"),
        dirty: this.dirty.has(this.treeOf(taskId)),
      }),
      stopEngine: async (taskId) => {
        this.stoppedEngines.push(taskId)
      },
      engineBusy: () => false,
      limits: () => ({ ...this.limits }),
      workerArgv: (runId) => ["bun", ...resolveRoveSpawn(["_workflow-worker", runId]).slice(1)],
    }
  }
}

export const nameOf = (turn: Turn): string => turn.prompt.split("\n", 1)[0] ?? ""

export const agentSteps = (view: WorkflowRunView): readonly WorkflowStepView[] =>
  (view.steps ?? []).filter((step) => step.kind === "agent")
