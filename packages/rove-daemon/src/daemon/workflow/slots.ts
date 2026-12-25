import type { WorkflowRun, WorkflowStep } from "../contracts/workflow-contracts.ts"
import { treeName } from "./prompts.ts"
import { treeOwner } from "./session.ts"

export const inFlight = (step: WorkflowStep): boolean =>
  step.status === "launching" || step.status === "running" || step.status === "stopping"

export function launches(run: WorkflowRun): number {
  return run.steps.filter((s) => s.call.kind === "agent" && s.status !== "held" && (s.attempted || !s.superseded))
    .length
}

const reads = (step: WorkflowStep): boolean => step.call.kind === "agent" && step.call.agent.mode === "read"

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
      !run.steps.some((old) => old.superseded && old.key === step.key && inFlight(old)) &&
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
