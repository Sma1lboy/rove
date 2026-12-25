import type { WorkflowAgent, WorkflowFact, WorkflowRun, WorkflowStep } from "../contracts/workflow-contracts.ts"
import type { SessionFacts, WorkflowHost } from "./host.ts"
import { earlierRuns, replaced, treeName } from "./prompts.ts"
import { knownPrs, mergedAs, prText } from "./pull-requests.ts"
import { readResult } from "./result-shape.ts"

const NOTE_MAX = 2_000

interface StepValue {
  readonly taskId: string
  readonly head: string | null
  readonly data: unknown
}

export function block(step: WorkflowStep, note: string): void {
  step.status = "blocked"
  step.note = note.slice(0, NOTE_MAX)
}

const agentOf = (step: WorkflowStep): WorkflowAgent | undefined =>
  step.call.kind === "agent" ? step.call.agent : undefined

const writes = (step: WorkflowStep): boolean => agentOf(step)?.mode === "write"

const markOf = (facts: SessionFacts | undefined): string =>
  facts
    ? `${facts.head ? `commit ${facts.head}` : "no commit"}, ${facts.dirty ? "with uncommitted changes" : "clean"}`
    : "not readable"

async function look(host: WorkflowHost, step: WorkflowStep): Promise<SessionFacts | undefined> {
  return step.taskId ? host.facts(step.taskId, step.machine).catch(() => undefined) : undefined
}

function placeOf(run: WorkflowRun, step: WorkflowStep): string {
  const tree = treeName(step)
  if (tree !== undefined) return `tree ${tree}`
  const from = run.steps.find((s) => s.id === step.from)
  return from ? placeOf(run, from) : step.id
}

function knownFact(run: WorkflowRun, step: WorkflowStep): WorkflowFact | undefined {
  const place = placeOf(run, step)
  const facts = run.steps.flatMap((s) => (s.fact && placeOf(run, s) === place ? [s.fact] : []))
  return facts.reduce<WorkflowFact | undefined>((last, fact) => (last && last.at > fact.at ? last : fact), undefined)
}

export async function recordFact(host: WorkflowHost, step: WorkflowStep, owner: WorkflowStep): Promise<void> {
  if (!writes(step)) return
  const facts = await look(host, owner)
  step.fact = facts && { ...facts, at: Date.now() }
}

export async function showFacts(host: WorkflowHost, step: WorkflowStep): Promise<void> {
  if (!writes(step) || !step.taskId) return
  step.shown = markOf(await look(host, step))
  step.note = `${(step.note ?? "").slice(0, NOTE_MAX - 200)}; its worktree: ${step.shown}`
}

export async function blockWithFacts(host: WorkflowHost, step: WorkflowStep, note: string): Promise<void> {
  step.note = note
  await showFacts(host, step)
  block(step, step.note)
}

export async function sameAsShown(
  { run, host }: { readonly run: WorkflowRun; readonly host: WorkflowHost },
  step: WorkflowStep,
): Promise<boolean> {
  if (!writes(step)) return true
  const mark = markOf(await look(host, step))
  const known = knownFact(run, step)
  if (mark === step.shown || (known && mark === markOf(known))) return true
  step.shown = mark
  block(step, `its worktree changed since it stopped: ${mark}. Check session ${step.taskId}, then resume again`)
  return false
}

const isTaken = (run: WorkflowRun, old: WorkflowStep): boolean =>
  run.steps.some((s) => s !== old && !replaced(s) && s.taskId === old.taskId)

async function finishedValue(
  host: WorkflowHost,
  step: WorkflowStep,
  now: SessionFacts,
): Promise<StepValue | undefined> {
  if (step.status === "done") return step.value as StepValue
  const taskId = step.taskId ?? ""
  const rows = await host.deliveries(taskId, step.machine).catch(() => [])
  const report = rows.find((row) => row.id === step.deliveryId && row.status === "reported")?.report
  if (report?.outcome !== "done") return undefined
  const { data, problem } = readResult(agentOf(step)?.schema, report.summary)
  return problem === undefined ? { taskId, head: now.head, data } : undefined
}

export async function vetReplay(
  { run, host }: { readonly run: WorkflowRun; readonly host: WorkflowHost },
  step: WorkflowStep,
): Promise<"start" | "wait" | { readonly value: StepValue }> {
  if (step.vetted || step.taskId || !writes(step)) return "start"
  const tree = treeName(step)
  const earlier = earlierRuns(run, step).filter(writes)
  const twin = earlier.findLast((s) => s.print === step.print && s.taskId && !isTaken(run, s))
  const last = (tree === undefined ? twin : undefined) ?? earlier.at(-1)
  if (!last) return "start"
  const now = await look(host, last)
  if (twin && now && !now.dirty) {
    const value = await finishedValue(host, twin, now)
    if (value && value.head === now.head) {
      step.taskId = twin.taskId
      step.machine = twin.machine
      step.fact = { ...now, at: Date.now() }
      return { value }
    }
  }
  const places = new Set(earlier.map((s) => placeOf(run, s)))
  const prs = await knownPrs(
    host,
    earlier,
    run.steps.filter((s) => s !== step && writes(s) && places.has(placeOf(run, s))),
  )
  const done = twin?.status === "done" ? (twin.value as StepValue) : undefined
  if (twin && done && !now?.head && mergedAs(prs, done.head)) {
    step.taskId = twin.taskId
    step.machine = twin.machine
    return { value: done }
  }
  const worktree = markOf(now)
  const mark = prs.length > 0 ? `${worktree}; pull requests: ${prText(prs)}` : worktree
  const known = knownFact(run, last)
  const expected = now !== undefined && known !== undefined && markOf(known) === worktree
  const reported = earlier.every((s) => s.status === "done" || s.cleared)
  const samePlace =
    JSON.stringify(agentOf(step)?.tree) === JSON.stringify(agentOf(last)?.tree) &&
    agentOf(step)?.machine === agentOf(last)?.machine
  const checked = new Set(earlier.flatMap((s) => s.cleared ?? []))
  const reasons = [
    ...(prs.some((pr) => !checked.has(pr.name)) ? ["starting it again could publish the same work twice"] : []),
    ...(expected ? [] : ["the worktree is not what the run has on record"]),
    ...(reported ? [] : ["it never reported back, so it may have published or sent something Rove cannot see"]),
    ...(samePlace ? [] : ["this step now asks for another worktree"]),
  ]
  if (reasons.length > 0) {
    if (!(step.again && step.shown === mark)) {
      step.shown = mark
      const where = last.taskId ? `session ${last.taskId}` : `a session on ${last.machine} that Rove could not find`
      block(
        step,
        `an earlier version of this step worked in ${where}: ${reasons.join("; ")}. Check what it already did, then resume to go on from there. Its worktree: ${mark}`,
      )
      return "wait"
    }
    for (const s of earlier) s.cleared = prs.map((pr) => pr.name)
  }
  if (now && samePlace && tree === undefined) step.from = last.id
  step.shown = mark
  step.vetted = true
  return "start"
}
