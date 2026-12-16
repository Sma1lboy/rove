/** @jsxImportSource @opentui/react */
import { expect, test } from "bun:test"
import type { RowToken } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { SidebarTree } from "../../src/tui-react/panes/sidebar/SidebarTree"
import { tabsByTask } from "../../src/tui-react/workspace/tabs/terminal-tabs-shared"
import { renderComponent } from "./harness"

const NOW = Date.now()

function task(id: string, over: Partial<Task> = {}): Task {
  return {
    id: toTaskId(id),
    title: id,
    repo: "/repos/rove",
    branch: `fix/${id}`,
    worktreePath: `/wt/${id}`,
    kind: "task",
    status: "in_progress",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    ...over,
  } as Task
}

async function render(
  tasks: readonly Task[],
  engineState?: ReadonlyMap<string, { state: string; at: number }>,
  rowTokens?: ReadonlyMap<string, readonly RowToken[]>,
): Promise<string> {
  tabsByTask.clear()
  const { frame } = await renderComponent(
    <SidebarTree
      tasks={tasks}
      selectedId={tasks[0]?.id ?? null}
      onSelect={() => {}}
      focused={true}
      width={34}
      // biome-ignore lint/suspicious/noExplicitAny: the harness's narrow map shape.
      engineState={engineState as any}
      rowTokens={rowTokens}
    />,
    { width: 34, height: 16 },
  )
  return await frame()
}

test("a mod's row token reaches the cells beside the branch", async () => {
  const tokens = new Map([
    ["claimed", [{ source: "examples.row-tokens", key: "claim", text: "@ana", expiresAt: NOW + 600_000 }]],
  ])
  const text = await render([task("claimed")], new Map([["claimed", { state: "idle", at: NOW }]]), tokens)
  expect(text).toContain("@ana")
})

test("an expired token is gone from the frame without waiting for a push", async () => {
  const tokens = new Map([
    ["claimed", [{ source: "examples.row-tokens", key: "claim", text: "@ana", expiresAt: NOW - 1 }]],
  ])
  const text = await render([task("claimed")], new Map([["claimed", { state: "idle", at: NOW }]]), tokens)
  expect(text).not.toContain("@ana")
})
