import type { WorkflowRun, WorkflowStep } from "../contracts/workflow-contracts.ts"
import { replaced, treeName } from "./prompts.ts"
import { treeOwner } from "./session.ts"

export const inFlight = (step: WorkflowStep): boolean =>
  step.status === "launching" || step.status === "running" || step.status === "stopping"

const reads = (step: WorkflowStep): boolean => step.call.kind === "agent" && step.call.agent.mode === "read"

export function launches(run: WorkflowRun, nextPrint?: string): number {
  const agents = run.steps.filter((s) => s.call.kind === "agent" && s.status !== "held")
  const current = agents.filter((s) => !replaced(s))
  const kept = new Set(current.map((s) => s.taskId))
  const old = agents.filter(
    (s) => replaced(s) && s.attempted && !(s.taskId && kept.has(s.taskId)) && (reads(s) || s.print !== nextPrint),
  )
  return current.length + old.length
}

function treeHolder(run: WorkflowRun, seen: ReadonlySet<string>, step: WorkflowStep): WorkflowStep | undefined {
  const tree = treeName(step)
  if (tree === undefined) return undefined
  const shared = reads(step) && treeOwner(run, step) !== undefined
  const at = run.steps.indexOf(step)
  return run.steps.find((other, i) => {
    if (other === step || treeName(other) !== tree || (shared && reads(other))) return false
    if (inFlight(other)) return true
    if (other.superseded || !seen.has(other.id)) return false
    return other.status === "blocked" || other.status === "stopped" || (other.status === "queued" && i < at)
  })
}

export function nextToLaunch(
  run: WorkflowRun,
  seen: ReadonlySet<string>,
  parallel: number,
  now: number,
): WorkflowStep | undefined {
  if (run.steps.filter(inFlight).length >= parallel) return undefined
  return run.steps.find(
    (step) =>
      step.status === "queued" &&
      !step.superseded &&
      seen.has(step.id) &&
      (step.retryAt ?? 0) <= now &&
      !run.steps.some((old) => replaced(old) && (old.key === step.key || old.print === step.print) && inFlight(old)) &&
      !treeHolder(run, seen, step),
  )
}

export function isMoving(run: WorkflowRun, seen: ReadonlySet<string>, step: WorkflowStep): boolean {
  if (inFlight(step)) return true
  if (step.superseded || !seen.has(step.id)) return false
  if (step.status === "asking") return true
  if (step.status !== "queued") return false
  const holder = treeHolder(run, seen, step)
  return !holder || isMoving(run, seen, holder)
}
