import type { ActiveGate } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { gateIsHeld } from "@sma1lboy/rove-daemon/daemon/contracts/gate-contracts.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { AttentionRow, GateRow } from "../transport/protocol.ts"

export function gateRows(gates: readonly ActiveGate[], tasks: readonly SerializedTask[]): GateRow[] {
  const titles = new Map(tasks.map((t) => [t.id, t.title]))
  return gates
    .filter((g) => g.status === "open" || (g.status === "answered" && g.handoff === "undelivered"))
    .map((g) => ({
      id: g.id,
      taskId: g.taskId,
      tabId: g.tabId,
      question: g.question,
      options: g.options.map((o) => ({ key: o.key, label: o.label, ...(o.detail ? { detail: o.detail } : {}) })),
      ...(g.recommended ? { recommended: g.recommended } : {}),
      ...(g.context ? { context: g.context } : {}),
      ...(g.group ? { group: g.group } : {}),
      ...(g.header ? { header: g.header } : {}),
      ...(g.look ? { look: g.look } : {}),
      ...(gateIsHeld(g) ? { held: true } : {}),
      status: g.status as GateRow["status"],
      ...(g.status === "answered" && g.handoff ? { handoff: g.handoff } : {}),
      ...(g.unsure ? { unsure: true } : {}),
      ...(g.sending ? { sending: true } : {}),
      ...(g.wait ? { wait: g.wait } : {}),
      ...(g.answer ? { answer: { option: g.answer.option, text: g.answer.text } } : {}),
      createdAt: g.createdAt,
      label: titles.get(g.taskId) ?? g.taskId,
    }))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id, undefined, { numeric: true }))
}

export function dismissHitsOnlyGates(
  attention: readonly AttentionRow[],
  taskId: string,
  tabId: string | undefined,
): boolean {
  const here = attention.filter((r) => r.taskId === taskId && r.tabId === (tabId ?? null))
  return here.length > 0 && here.every((r) => r.state === "decision_needed")
}
