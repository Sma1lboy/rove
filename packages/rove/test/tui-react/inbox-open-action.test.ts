import type { AttentionInboxItem } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { expect, it, vi } from "vitest"
import { requestInboxItemOpen, updateEpisode } from "../../src/tui-react/workspace/inbox/inbox-open-action"

const item: AttentionInboxItem = { taskId: "task-1", tabId: "tab-2", state: "error", unread: true, at: 123 }

it("only reads when navigating, leaving unavailable items alone", () => {
  const rpc = { updateAttention: vi.fn().mockResolvedValue(true) }
  expect(requestInboxItemOpen(item, false, rpc, vi.fn())).toBe(false)
  expect(rpc.updateAttention).not.toHaveBeenCalled()
  expect(requestInboxItemOpen(item, true, rpc, vi.fn())).toBe(true)
  expect(rpc.updateAttention).toHaveBeenCalledWith({ key: "task-1\0tab-2", at: 123 }, "read")
})

it("keeps a missing report separate from its engine and decision", async () => {
  const rpc = { updateAttention: vi.fn().mockResolvedValue(true) }
  const missing: AttentionInboxItem = {
    ...item,
    state: "report_missing",
    detail: { delivery: { id: "d-12", cause: "turn-complete" } },
  }
  expect(requestInboxItemOpen(missing, true, rpc, vi.fn())).toBe(true)
  await updateEpisode(missing, rpc, "handle")
  expect(rpc.updateAttention.mock.calls).toEqual(
    ["read", "handle"].map((action) => [{ key: "\0delivery\0d-12", at: 123 }, action]),
  )
  const gate: AttentionInboxItem = {
    ...item,
    state: "decision_needed",
    detail: { gate: { id: "g-1", question: "?", options: [] } },
  }
  expect(await updateEpisode(gate, rpc, "handle")).toBe(false)
  expect(await updateEpisode(gate, rpc, "later")).toBe(false)
  expect(rpc.updateAttention).toHaveBeenCalledTimes(2)
})
