import { DELIVERY_PROMPT_HEAD_CHARS, type Delivery } from "../contracts/delivery-contracts.ts"
import type { WorkflowRun, WorkflowStep } from "../contracts/workflow-contracts.ts"
import { type ApiParam, type WorkflowHost, codeOf } from "./host.ts"
import { continuePrompt, firstPrompt, fixPrompt, treeName } from "./prompts.ts"
import { block, blockWithFacts, recordFact, sameAsShown, showFacts } from "./replay-check.ts"
import { readResult } from "./result-shape.ts"

const TRY_LATER = new Set(["ENGINE_LIMIT", "ENGINE_ADMISSION_BUSY"])
const NOTHING_RUNNING = new Set(["ENGINE_NOT_RUNNING", "NO_ENGINE_TAB", "TASK_NOT_FOUND"])

export interface SessionContext {
  readonly run: WorkflowRun
  readonly host: WorkflowHost
  save(): Promise<void>
}

const groupIdOf = (run: WorkflowRun, step: WorkflowStep): string => `workflow:${run.id}:${step.id}`

const serial = (id: string | undefined): number => Number(id?.slice(2) ?? 0)

const agentOf = (step: WorkflowStep) => {
  if (step.call.kind !== "agent") throw new Error("not an agent step")
  return step.call.agent
}

export function treeOwner(run: WorkflowRun, step: WorkflowStep): WorkflowStep | undefined {
  if (step.from) return run.steps.find((s) => s.id === step.from)
  const tree = treeName(step)
  return tree === undefined ? undefined : run.steps.find((s) => s !== step && s.taskId && treeName(s) === tree)
}

function machineFor(run: WorkflowRun, step: WorkflowStep): string | undefined {
  const asked = agentOf(step).machine
  const owner = treeOwner(run, step)
  if (!owner) return asked
  if (asked !== undefined && asked !== owner.machine)
    throw new Error(`tree ${treeName(step)} is on ${owner.machine ?? "this machine"}, not on ${asked}`)
  return owner.machine
}

async function locate(
  { run, host }: SessionContext,
  step: WorkflowStep,
): Promise<{ readonly taskId?: string; readonly delivery?: Delivery }> {
  const taskId = step.taskId ?? (await host.findTask(groupIdOf(run, step), step.machine))
  if (!taskId) return {}
  const rows = await host.deliveries(taskId, step.machine)
  const sending = step.say !== undefined || !step.deliveryId
  const delivery = sending
    ? rows
        .filter((d) => d.source === "send" && serial(d.id) > serial(step.deliveryId))
        .sort((a, b) => serial(a.id) - serial(b.id))
        .find((d) => sentBy(run, step, d))
    : rows.find((d) => d.id === step.deliveryId)
  return { taskId, ...(delivery ? { delivery } : {}) }
}

const textToSend = (run: WorkflowRun, step: WorkflowStep): string => step.say ?? firstPrompt(run, step)

const sentBy = (run: WorkflowRun, step: WorkflowStep, delivery: Delivery): boolean =>
  textToSend(run, step).slice(0, DELIVERY_PROMPT_HEAD_CHARS) === delivery.promptHead

const reportMark = (delivery: Delivery): string => `${delivery.id}@${delivery.report?.at}`

function usable(step: WorkflowStep, delivery: Delivery): boolean {
  if (delivery.status === "awaiting") return step.cut !== true
  return delivery.status === "reported" && reportMark(delivery) !== step.judged
}

function attach(step: WorkflowStep, deliveryId: string): void {
  step.deliveryId = deliveryId
  step.status = "running"
  step.say = undefined
  step.cut = undefined
  step.again = undefined
  step.note = undefined
  step.retryAt = undefined
}

function speak(step: WorkflowStep, text: string): void {
  step.say = text
  step.turn += 1
  step.cut = undefined
}

const lost = (delivery: Delivery | undefined): string => {
  const missing = delivery?.missing
  if (!missing) return "the session ended this step without a usable report"
  return `the session ended its turn without a report (${missing.cause}${missing.note ? `: ${missing.note}` : ""})`
}

function addParams(run: WorkflowRun, step: WorkflowStep, prompt: string): Record<string, ApiParam> {
  const { engine, model, effort, profile, tree, prompt: asked } = agentOf(step)
  const owner = treeOwner(run, step)
  const line = asked.trim().split("\n", 1)[0] ?? ""
  const where: Record<string, ApiParam> = owner?.taskId
    ? { parent: owner.taskId, "no-worktree": true }
    : {
        repo: run.repo,
        ...(run.origin && !step.machine ? { parent: run.origin.taskId } : { "no-parent": true }),
        ...(typeof tree === "object" ? { "base-branch": tree.at } : {}),
        ...(step.machine ? { "engine-there": true } : {}),
      }
  return {
    ...where,
    command: engine,
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {}),
    ...(profile ? { profile } : {}),
    title: `${step.phase ? `${step.phase} · ` : ""}${line}`.slice(0, 80),
    "group-id": groupIdOf(run, step),
    "expect-report": true,
    "no-dispatcher": true,
    prompt,
  }
}

export async function openSession(ctx: SessionContext, step: WorkflowStep, tried: boolean): Promise<void> {
  const { run, host } = ctx
  step.machine ??= machineFor(run, step)
  const again = step.again === true
  const found = tried || step.taskId ? await locate(ctx, step) : {}
  step.taskId = found.taskId ?? step.taskId
  if (found.delivery && usable(step, found.delivery)) return attach(step, found.delivery.id)
  if (found.delivery) {
    step.deliveryId = found.delivery.id
    step.say = undefined
  }
  if (step.deliveryId && step.say === undefined && !again) throw new Error(lost(found.delivery))
  if (step.taskId && again && !(await sameAsShown(ctx, step))) return
  if (step.deliveryId && step.say === undefined) speak(step, continuePrompt(run, step.note))
  if (tried && !step.taskId && step.machine && !again)
    throw new Error(`the start on ${step.machine} was cut off and no session was found there; check it, then resume`)
  step.again = undefined
  const route = { ...(step.machine ? { machine: step.machine } : {}) }
  step.say ??= firstPrompt(run, step)
  const prompt = step.say
  const owner = step.taskId ? step : treeOwner(run, step)
  if (owner) await recordFact(host, step, owner)
  await ctx.save()
  const sent = step.taskId
    ? await host.api(
        "send",
        { "task-id": step.taskId, prompt, plain: true, "expect-report": true },
        { ...route, once: `${groupIdOf(run, step)}:${step.turn}` },
      )
    : await host.api("add", addParams(run, step, prompt), route)
  if (typeof sent.taskId === "string") step.taskId = sent.taskId
  if (typeof sent.deliveryId !== "string") throw new Error("the session started without a report to wait for")
  if (!owner) await recordFact(host, step, step)
  attach(step, sent.deliveryId)
}

export async function openFailed(ctx: SessionContext, step: WorkflowStep, err: unknown): Promise<void> {
  const found = await locate(ctx, step).catch(() => ({ taskId: undefined, delivery: undefined }))
  step.taskId = found.taskId ?? step.taskId
  if (found.delivery && usable(step, found.delivery)) return attach(step, found.delivery.id)
  const why = err instanceof Error ? err.message : String(err)
  if (!TRY_LATER.has(codeOf(err))) return blockWithFacts(ctx.host, step, why)
  step.status = "queued"
  step.note = why
  step.retryAt = Date.now() + ctx.host.timing.retryMs
}

export async function checkSession(
  { run, host }: SessionContext,
  step: WorkflowStep,
): Promise<{ readonly value: unknown } | null> {
  if (!step.taskId || !step.deliveryId) {
    if (step.status === "running") block(step, "its session is not on record")
    return null
  }
  const delivery = (await host.deliveries(step.taskId, step.machine)).find((d) => d.id === step.deliveryId)
  if (delivery?.status === "awaiting") return null
  const report = delivery?.report
  if (delivery?.status !== "reported" || !report) {
    if (step.status === "running")
      await blockWithFacts(host, step, delivery ? lost(delivery) : "its session or report is gone")
    return null
  }
  if (reportMark(delivery) === step.judged) return null
  const { schema, mode } = agentOf(step)
  if (report.outcome !== "done") {
    step.judged = reportMark(delivery)
    await blockWithFacts(host, step, `reported ${report.outcome}: ${report.summary}`)
    return null
  }
  const read = readResult(schema, report.summary)
  const facts = await host.facts(step.taskId, step.machine)
  const problem = read.problem ?? (mode === "write" && facts.dirty ? "the worktree has uncommitted changes" : undefined)
  step.judged = reportMark(delivery)
  if (problem === undefined && mode === "write") step.fact = { ...facts, at: Date.now() }
  if (problem === undefined) return { value: { taskId: step.taskId, head: facts.head, data: read.data } }
  if (step.nudged) {
    await blockWithFacts(host, step, problem)
    return null
  }
  step.nudged = true
  speak(step, fixPrompt(run, problem))
  step.status = "queued"
  return null
}

export async function haltSession(ctx: SessionContext, step: WorkflowStep): Promise<void> {
  const { run, host } = ctx
  step.taskId ??= await host.findTask(groupIdOf(run, step), step.machine)
  if (step.taskId && step.machine) {
    await host.api("interrupt", { "task-id": step.taskId }, { machine: step.machine }).catch((err: unknown) => {
      if (!NOTHING_RUNNING.has(codeOf(err))) throw err
    })
  } else if (step.taskId) await host.stopEngine(step.taskId)
  await showFacts(host, step)
  step.status = "stopped"
  step.cut = true
  step.halt = undefined
}
