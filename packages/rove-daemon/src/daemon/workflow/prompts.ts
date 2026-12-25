import type { WorkflowRun, WorkflowStep } from "../contracts/workflow-contracts.ts"
import { shapeText } from "./result-shape.ts"

const REPORT_MAX = 1_500

export const treeName = (step: WorkflowStep): string | undefined =>
  step.call.kind === "agent" && typeof step.call.agent.tree === "string" ? step.call.agent.tree : undefined

export const replaced = (step: WorkflowStep): boolean => step.superseded === true || step.stale === true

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

function lastReport(step: WorkflowStep, earlier: readonly WorkflowStep[]): string {
  if (step.call.kind !== "agent" || step.call.agent.mode !== "write") return ""
  const value = earlier.findLast((s) => s.status === "done")?.value as { readonly data?: unknown } | undefined
  return value?.data ? ` Its last report: ${JSON.stringify(value.data).slice(0, REPORT_MAX)}` : ""
}

function earlierWork(run: WorkflowRun, step: WorkflowStep): string[] {
  const earlier = earlierRuns(run, step).filter((s) => s.taskId)
  if (earlier.length === 0) return []
  const names = earlier.map((s) => (s.machine ? `${s.taskId} on ${s.machine}` : s.taskId)).join(", ")
  return [
    `- An earlier version of this step already ran in session ${names}. Before you change or publish anything, check git log, git status, and any branch or pull request it made. Keep what is already done and do not repeat it.${step.shown ? ` Rove just checked that worktree: ${step.shown}.` : ""}${lastReport(step, earlier)}`,
  ]
}

export function firstPrompt(run: WorkflowRun, step: WorkflowStep): string {
  if (step.call.kind !== "agent") throw new Error("only agent steps have a prompt")
  const { prompt, input, mode, schema } = step.call.agent
  return [
    prompt,
    ...(input === undefined ? [] : ["", "Input:", "```json", JSON.stringify(input, null, 2), "```"]),
    "",
    `[ROVE WORKFLOW] This is one step of workflow ${run.id}.`,
    mode === "write"
      ? "- Commit your work on the current branch before you report, and leave no uncommitted changes."
      : "- Only read. Do not edit files, commit or publish. Report with --allow-empty.",
    ...earlierWork(run, step),
    "- Do not start other sessions for this step.",
    "- Report outcome done when you finished the step, even if your verdict on someone else's work is negative. Use blocked or failed only when you could not finish.",
    schema === undefined
      ? "- Put the full answer in the report summary."
      : `- The report summary must be only JSON of this shape (a key ending in ? is optional, a|b is a choice): ${shapeText(schema)}. Use report --json - when quoting is awkward.`,
  ].join("\n")
}

export function continuePrompt(run: WorkflowRun, step: WorkflowStep): string {
  return `[ROVE WORKFLOW] Continue your step of workflow ${run.id} from where it stopped${step.note ? ` (${step.note})` : ""}. First check git log, git status and anything already published, and do not repeat finished work. The whole step, in case its first message never reached you:\n\n${firstPrompt(run, step)}`
}

export function fixPrompt(run: WorkflowRun, problem: string): string {
  return `[ROVE WORKFLOW] Your report for workflow ${run.id} could not be used: ${problem}. Fix only that and report again as the first message asked.`
}
