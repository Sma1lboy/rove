import type { Gate } from "../contracts/gate-contracts.ts"
import type { GatesStore } from "./gates-store.ts"

export function formatGateAnswer(gate: Gate): string {
  if (gate.forward !== undefined) return gate.forward
  if (gate.skipped)
    return [
      `[ROVE GATE ${gate.id} skipped] ${gate.question}`,
      "The owner skipped this question and picked nothing. That is not a yes: go on by your own judgement without what needed one, and do not ask it again in other words.",
    ].join("\n")
  const lines = [`[ROVE GATE ${gate.id} answered] ${gate.question}`]
  const optionKey = gate.answer?.option
  const label = gate.options.find((o) => o.key === optionKey)?.label
  const text = gate.answer?.text
  if (optionKey !== undefined) {
    lines.push(`Answer: ${optionKey}${label ? ` — ${label}` : ""}`)
    if (text) lines.push(`Note: ${text}`)
  } else if (text) {
    lines.push(`Answer: ${text}`)
  }
  if (gate.answer?.look) lines.push(`Look picked on the card: ${JSON.stringify(gate.answer.look)}`)
  return lines.join("\n")
}

export interface GateHandoff {
  readonly text: string
  readonly gateIds: readonly string[]
}

export function takeUndeliveredGateAnswers(
  gates: Pick<GatesStore, "undeliveredFor" | "carryWithSend">,
  taskId: string,
  tabId: string | null | undefined,
): GateHandoff | null {
  const owed = gates.undeliveredFor(taskId, tabId)
  if (owed.length === 0) return null
  const gateIds = owed.map((g) => g.id)
  gates.carryWithSend(gateIds)
  return { text: owed.map(formatGateAnswer).join("\n\n"), gateIds }
}

export function withGateAnswers(prompt: string, handoff: GateHandoff | null): string {
  return handoff ? `${handoff.text}\n\n${prompt}` : prompt
}

export type GateLedger = Pick<GatesStore, "undeliveredFor" | "carryWithSend" | "markDelivered">

export function carryOwedGateAnswers(
  gates: GateLedger | undefined,
  taskId: string,
  tabId: string | null | undefined,
  prompt: string,
): { prompt: string; commit(): Promise<void> } {
  const handoff = gates ? takeUndeliveredGateAnswers(gates, taskId, tabId) : null
  return {
    prompt: withGateAnswers(prompt, handoff),
    commit: async () => {
      if (handoff && gates) await gates.markDelivered(handoff.gateIds)
    },
  }
}
