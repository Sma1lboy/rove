import { GATE_UNDO_MS } from "../contracts/gate-contracts.ts"
import type { WorkflowStep } from "../contracts/workflow-contracts.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import type { WorkflowContext, WorkflowHost } from "./host.ts"
import { block } from "./steps.ts"

export async function checkQuestion(
  { run, host }: WorkflowContext,
  step: WorkflowStep,
  log: (text: string) => void,
): Promise<{ readonly value: string | null } | null> {
  if (step.call.kind !== "ask") return null
  const { question, options, answersWithLabel } = step.call.ask
  const mark = { run: run.id, step: `${step.id}:${step.turn}` }
  const gate = step.gateId
    ? host.gates.get(step.gateId)
    : host.gates.list({ status: "all" }).find((g) => g.workflow?.run === mark.run && g.workflow.step === mark.step)
  if (!gate) {
    if (step.gateId) {
      block(step, "the question is gone")
      return null
    }
    const taskId = run.origin?.taskId ?? run.steps.find((s) => s.taskId && !s.machine)?.taskId
    if (!taskId) throw new Error("ask needs a session on this computer to show the question in")
    const tab = run.origin ? { tabId: run.origin.tabId } : {}
    step.gateId = (await host.gates.raise({ taskId, ...tab, question, options, workflow: mark })).id
    return null
  }
  step.gateId = gate.id
  if (gate.skipped) return Date.now() < Date.parse(gate.skipped) + GATE_UNDO_MS ? null : { value: null }
  if (gate.status === "withdrawn") block(step, "the question was withdrawn")
  if (gate.status !== "answered" || !gate.answer) return null
  const { option, text } = gate.answer
  if (option === undefined) return { value: text ?? "" }
  if (text) log(text)
  return { value: answersWithLabel ? (options.find((o) => o.key === option)?.label ?? option) : option }
}

export function dropQuestion(host: WorkflowHost, step: WorkflowStep): void {
  const gate = step.gateId ? host.gates.get(step.gateId) : undefined
  if (gate?.status === "open") host.gates.withdraw(gate.id).catch((err) => logDaemonError("workflow-gate", err))
}
