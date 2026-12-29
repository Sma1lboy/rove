import type bots from "./bots-fixture.json"

export function demoGates(rows: typeof bots.gates, query: URLSearchParams) {
  const wait = query.get("answer")
  const gates = rows.map((gate) => {
    if (gate.id !== "g-b1" || (wait !== "busy" && wait !== "draft" && wait !== "menu")) return gate
    return {
      ...gate,
      status: "answered",
      handoff: "undelivered",
      answer: { option: "wait" },
      wait: wait === "menu" ? { reason: wait, detail: "Trust this folder" } : { reason: wait },
    }
  })
  const attention = gates.map((gate) => ({
    taskId: gate.taskId,
    tabId: gate.tabId,
    state: "decision_needed",
    gateId: gate.id,
    at: { ...gate.createdAt, $as: "ms" },
    unread: true,
    ...(gate.status === "answered" ? { owed: true } : {}),
  }))
  return { gates, attention }
}
