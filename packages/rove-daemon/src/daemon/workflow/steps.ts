import type { WorkflowAgent, WorkflowRun, WorkflowStep } from "../contracts/workflow-contracts.ts"

export const NOTE_MAX = 2_000

export const maybeAgent = (step: WorkflowStep): WorkflowAgent | undefined =>
  step.call.kind === "agent" ? step.call.agent : undefined

export function agentOf(step: WorkflowStep): WorkflowAgent {
  const agent = maybeAgent(step)
  if (!agent) throw new Error("not an agent step")
  return agent
}

export const reads = (step: WorkflowStep): boolean => maybeAgent(step)?.mode === "read"

export const writes = (step: WorkflowStep): boolean => maybeAgent(step)?.mode === "write"

export function treeName(step: WorkflowStep): string | undefined {
  const tree = maybeAgent(step)?.tree
  return typeof tree === "string" ? tree : undefined
}

export const replaced = (step: WorkflowStep): boolean => step.superseded === true || step.stale === true

export const inFlight = (step: WorkflowStep): boolean =>
  step.status === "launching" || step.status === "running" || step.status === "stopping"

export const isOver = (step: WorkflowStep): boolean => step.status === "done" || step.status === "failed"

export function block(step: WorkflowStep, note: string): void {
  step.status = "blocked"
  step.note = note.slice(0, NOTE_MAX)
}

export function cutOff(step: WorkflowStep): void {
  step.status = step.attempted ? "stopping" : "stopped"
}

export function treeOwner(run: WorkflowRun, step: WorkflowStep): WorkflowStep | undefined {
  if (step.from) return run.steps.find((s) => s.id === step.from)
  const tree = treeName(step)
  return tree === undefined ? undefined : run.steps.find((s) => s !== step && s.taskId && treeName(s) === tree)
}

export function earlierRuns(run: WorkflowRun, step: WorkflowStep): WorkflowStep[] {
  const tree = treeName(step)
  return run.steps.filter(
    (s) =>
      s !== step &&
      replaced(s) &&
      s.attempted &&
      (s.taskId || s.machine) &&
      (s.key === step.key || s.print === step.print || (tree !== undefined && treeName(s) === tree)),
  )
}
