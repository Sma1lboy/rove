import type bots from "./bots-fixture.json"

type Row = Record<string, unknown>

const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value)

export function demoContinuing<T>(subscribed: T): T {
  if (!isRow(subscribed) || !Array.isArray(subscribed.attention)) return subscribed
  const attention = subscribed.attention.map((row) =>
    isRow(row) && isRow(row.interrupted)
      ? { ...row, interrupted: { ...row.interrupted, autoAt: { $in_min: 600, $as: "ms" } } }
      : row,
  )
  return { ...subscribed, attention }
}

export function demoAttentionUpdate<T>(rows: readonly T[], args: Row, at: (value: unknown) => unknown): T[] {
  const same = (row: T): row is T & Row =>
    isRow(row) && (args.gateId ? row.gateId === args.gateId : row.episodeKey === args.key && at(row.at) === args.at)
  if (args.action === "handle") return rows.filter((row) => !same(row))
  if (args.action === "hold")
    return rows.map((row) => {
      if (!same(row) || !isRow(row.interrupted)) return row
      const { autoAt: _planned, ...interrupted } = row.interrupted
      return { ...row, interrupted }
    })
  const change =
    args.action === "later"
      ? { later: true }
      : args.action === "restore"
        ? { later: false }
        : args.action === "read"
          ? { unread: false }
          : null
  return change ? rows.map((row) => (same(row) ? { ...row, ...change } : row)) : [...rows]
}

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
