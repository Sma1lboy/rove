import { displayWidth } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { describe, expect, it } from "vitest"
import { renderExport } from "../../src/cli/commands/export-cmd.ts"

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: toTaskId("01HZ0000000000000000000001"),
    title: "Fix the thing",
    repo: "/home/u/repo",
    branch: "rove/fix-thing-01",
    worktreePath: "/home/u/.rove/worktrees/repo/fix-thing-01",
    status: "in_progress",
    vendor: "claude",
    createdAt: "2026-06-23T00:00:00.000Z",
    updatedAt: "2026-06-23T00:00:00.000Z",
    ...overrides,
  }
}

describe("renderExport", () => {
  it("emits a JSON array that round-trips and carries the documented fields", () => {
    const parsed = JSON.parse(renderExport([task()], "json"))
    expect(Array.isArray(parsed)).toBe(true)
    expect(parsed[0]).toMatchObject({
      id: "01HZ0000000000000000000001",
      title: "Fix the thing",
      status: "in_progress",
      vendor: "claude",
      branch: "rove/fix-thing-01",
      repo: "/home/u/repo",
      worktreePath: "/home/u/.rove/worktrees/repo/fix-thing-01",
    })
  })

  it("quotes and escapes CSV fields containing commas or quotes", () => {
    const csv = renderExport([task({ title: 'a, "b"' })], "csv")
    expect(csv.split("\n")[1]).toContain('"a, ""b"""')
  })

  it("aligns table columns by terminal display width, not code-unit length (CJK titles)", () => {
    const asciiTitle = "ab"
    const cjkTitle = String.fromCodePoint(0x4e2d, 0x6587)
    const ascii = renderExport([task({ id: toTaskId("01HZ0000000000000000000001"), title: asciiTitle })], "table")
    const cjk = renderExport([task({ id: toTaskId("01HZ0000000000000000000002"), title: cjkTitle })], "table")
    expect(displayWidth(ascii.split("\n")[1])).toBe(displayWidth(cjk.split("\n")[1]))
  })
})
