import { describe, expect, test } from "bun:test"
import type { RowStatus, TaskRow } from "rove-bridge/protocol"
import { widgetSessions } from "../src/desktop/ios-widget.ts"

const task = (id: string, rowStatus: RowStatus): TaskRow =>
  ({ id, title: id, label: id, repo: "/r/app", kind: "task", branch: id, rank: 1, rowStatus }) as TaskRow

describe("what the iOS widgets are told", () => {
  test("only sessions that need a look are sent, a failed one as an error", () => {
    const rows = widgetSessions([
      task("ask", { kind: "needs-input", since: 0 }),
      task("dead", { kind: "attention", reason: "dead", since: 0 }),
      task("busy", { kind: "running", since: 0 }),
      task("quiet", { kind: "idle", since: 0 }),
    ])
    expect(rows.map((row) => [row.id, row.state])).toEqual([
      ["ask", "needs"],
      ["dead", "error"],
      ["busy", "running"],
    ])
  })
})
