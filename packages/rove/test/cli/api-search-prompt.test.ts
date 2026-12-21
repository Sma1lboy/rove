import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { searchTasks } from "@sma1lboy/rove-core/engine/history/session-search.ts"
import { expect, it, vi } from "vitest"
import { FakeClient, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

vi.mock("@sma1lboy/rove-core/engine/history/session-search.ts", () => ({
  PER_SESSION: 3,
  searchTasks: vi.fn(async () => ({ query: "x", matches: [], skipped: [], truncated: false })),
}))

it("search keeps each task's prompt: codex and antigravity sessions are found by it", async () => {
  const row = taskFixture({ prompt: "fix the login" })
  const client = new FakeClient({
    "task.list": (payload) => {
      const fields = (payload as { fields?: string[] } | undefined)?.fields
      return { tasks: [fields ? Object.fromEntries(Object.entries(row).filter(([k]) => fields.includes(k))) : row] }
    },
  })
  await invokeVerb("search", ["--query", "x"], { client, runtime: stubRuntime() })
  expect(vi.mocked(searchTasks).mock.calls[0]?.[0]).toMatchObject([{ id: "t1", prompt: "fix the login" }])
})
