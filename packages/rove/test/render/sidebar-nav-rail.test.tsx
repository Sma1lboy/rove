/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { SidebarTree } from "../../src/tui-react/panes/sidebar/SidebarTree"
import { renderComponent } from "./harness"

function task(id: string, over: Partial<Task> = {}): Task {
  return {
    id: toTaskId(id),
    title: `row-${id}`,
    repo: "/repos/rove",
    branch: `feat/${id}`,
    worktreePath: `/wt/${id}`,
    kind: "task",
    status: "in_progress",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    ...over,
  }
}

function tree(over: Partial<Parameters<typeof SidebarTree>[0]> = {}) {
  return (
    <SidebarTree
      tasks={[task("a"), task("b")]}
      selectedId="a"
      onSelect={() => {}}
      focused={true}
      width={24}
      {...over}
    />
  )
}

async function labelLines(frame: () => Promise<string>): Promise<Record<string, number>> {
  const lines = (await frame()).split("\n")
  const out: Record<string, number> = {}
  for (const label of ["Kanban", "Routines", "Issues"]) {
    const index = lines.findIndex((line) => line.includes(label))
    if (index >= 0) out[label] = index
  }
  return out
}

test("every destination gets its own line, in declared order", async () => {
  const { frame } = await renderComponent(tree(), { width: 24, height: 40 })
  const lines = await labelLines(frame)

  const rendered = Object.entries(lines)
    .sort(([, a], [, b]) => a - b)
    .map(([label]) => label)
  expect(rendered).toEqual(["Kanban", "Routines", "Issues"])
  expect(new Set(Object.values(lines)).size).toBe(3)
})

test.each(["terminal", "kanban.board", "automations", "issues.github"] as const)(
  "the task list stays visible while the rail selects %s",
  async (nav) => {
    const { frame } = await renderComponent(tree({ nav }), { width: 24, height: 40 })
    expect(await frame()).toContain("row-a")
  },
)
