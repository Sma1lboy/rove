import { approveCodex, createCodexNotifier } from "@sma1lboy/rove-core/engine/adapters/codex-local/headless.ts"
import { expect, it } from "vitest"

function record() {
  const events: unknown[] = []
  const noop = () => {}
  const notify = createCodexNotifier({
    stream: (text) => events.push(text),
    settle: noop,
    turnStart: noop,
    compacted: noop,
    compacting: noop,
    tool: (label) => events.push(label),
    output: (text) => events.push(text),
    note: noop,
    turnEnd: (error) => events.push(error),
  })
  notify("turn/started", { turn: { id: "current" } })
  return { events, notify }
}

it("restores the previous command and its own output when a parallel command finishes", () => {
  const { events, notify } = record()
  const a = { type: "commandExecution", id: "a", command: "one" }
  const b = { type: "commandExecution", id: "b", command: "two" }
  notify("item/started", { item: a })
  notify("item/commandExecution/outputDelta", { itemId: "a", delta: "A" })
  notify("item/started", { item: b })
  notify("item/commandExecution/outputDelta", { itemId: "a", delta: "1" })
  notify("item/commandExecution/outputDelta", { itemId: "b", delta: "B" })
  notify("item/completed", { item: b })
  notify("item/commandExecution/outputDelta", { itemId: "b", delta: "late" })
  notify("item/completed", { item: a })
  expect(events).toEqual(["Bash one", "A", "Bash two", "B", "Bash one", "A1", null])
})

it("preserves a terminal quota error without treating a retry or another turn as a failure", () => {
  const { events, notify } = record()
  notify("error", { turnId: "current", willRetry: false, error: { message: "Usage limit reached" } })
  notify("error", { turnId: "previous", willRetry: false, error: { message: "stale" } })
  notify("turn/completed", { turn: { id: "current", status: "failed" } })
  notify("turn/started", { turn: { id: "next" } })
  notify("error", { turnId: "next", willRetry: true, error: { message: "retrying" } })
  notify("turn/completed", { turn: { id: "next", status: "completed" } })
  notify("item/agentMessage/delta", { turnId: "next", delta: "late" })
  expect(events).toEqual(["Usage limit reached", undefined])
})

it("shows only offered decisions and never widens an approval from a stale reply", async () => {
  const result = await approveCodex(
    {
      ask: async (card) => {
        expect(card.options.map((option) => option.key)).toEqual(["allow", "deny"])
        expect(card.body).toContain("printf ok")
        return "always"
      },
    },
    "item/commandExecution/requestApproval",
    { command: "printf ok", approvalId: "one", availableDecisions: ["accept", "cancel"] },
  )
  expect(result).toEqual({ decision: "cancel" })
})

it("keeps a permission grant scoped to the turn", async () => {
  const permissions = { network: { enabled: true } }
  for (const key of ["deny", "allow"]) {
    expect(
      await approveCodex({ ask: async () => key }, "item/permissions/requestApproval", { itemId: "a", permissions }),
    ).toEqual({
      scope: "turn",
      permissions: key === "allow" ? permissions : {},
    })
  }
})
