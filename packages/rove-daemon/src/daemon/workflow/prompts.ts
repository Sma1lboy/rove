import type { WorkflowRun, WorkflowStep } from "../contracts/workflow-contracts.ts"
import { shapeText } from "./result-shape.ts"
import { agentOf, earlierRuns, writes } from "./steps.ts"

const REPORT_MAX = 1_500
const RESULT_NOTICE_MAX = 8_000

function lastReport(step: WorkflowStep, earlier: readonly WorkflowStep[]): string {
  if (!writes(step)) return ""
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
  const { prompt, input, mode, schema, jsonSchema } = agentOf(step)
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
    ...(jsonSchema
      ? [
          `- The report summary must be only JSON that fits this JSON Schema: ${JSON.stringify(jsonSchema)}. Use report --json - when quoting is awkward.`,
        ]
      : schema === undefined
        ? ["- Put the full answer in the report summary."]
        : [
            `- The report summary must be only JSON of this shape (a key ending in ? is optional, a|b is a choice): ${shapeText(schema)}. Use report --json - when quoting is awkward.`,
          ]),
  ].join("\n")
}

export function continuePrompt(run: WorkflowRun, step: WorkflowStep): string {
  return `[ROVE WORKFLOW] Continue your step of workflow ${run.id} from where it stopped${step.note ? ` (${step.note})` : ""}. First check git log, git status and anything already published, and do not repeat finished work. The whole step, in case its first message never reached you:\n\n${firstPrompt(run, step)}`
}

export function fixPrompt(run: WorkflowRun, problem: string): string {
  return `[ROVE WORKFLOW] Your report for workflow ${run.id} could not be used: ${problem}. Fix only that and report again as the first message asked.`
}

export function endNotice(run: WorkflowRun, apiCommand: string): string {
  const done = run.status === "done"
  const body = done ? JSON.stringify(run.result, null, 2) : (run.reason ?? "")
  const more = `${apiCommand} workflow-status --run ${run.id}`
  const next = done ? more : `${more}\nContinue: ${apiCommand} workflow-resume --run ${run.id}`
  return `[ROVE WORKFLOW] ${run.id} ${run.status}.\n${body.slice(0, RESULT_NOTICE_MAX)}\nDetails: ${next}`
}
