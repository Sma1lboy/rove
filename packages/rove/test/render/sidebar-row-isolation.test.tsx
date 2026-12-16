/** @jsxImportSource @opentui/react */
import { expect, mock, test } from "bun:test"
import type { TaskEngineState } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { useState } from "react"
import * as rowStatus from "../../src/tui-react/workspace/sidebar/row-status-sync"

const renders = new Map<string, number>()
const realUseTaskRowStatus = rowStatus.useTaskRowStatus
mock.module("../../src/tui-react/workspace/sidebar/row-status-sync", () => ({
  ...rowStatus,
  useTaskRowStatus: (taskId: string) => {
    renders.set(taskId, (renders.get(taskId) ?? 0) + 1)
    return realUseTaskRowStatus(taskId)
  },
}))

const { SidebarTree } = await import("../../src/tui-react/panes/sidebar/SidebarTree")
const { act, renderComponent } = await import("./harness")

type TabStates = ReadonlyMap<string, ReadonlyMap<string, TaskEngineState>>

function task(id: string): Task {
  return {
    id: toTaskId(id),
    title: id,
    repo: "/repos/rove",
    branch: `feat/${id}`,
    worktreePath: `/wt/${id}`,
    kind: "task",
    status: "in_progress",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
  }
}

const IDS = ["a", "b", "c", "d"]
const TASKS = IDS.map(task)
const NOW = Date.now() - 10 * 60_000
let setTabStates: (next: TabStates) => void = () => {}

function Host() {
  const [engineTabState, set] = useState<TabStates>(new Map())
  setTabStates = set
  return (
    <SidebarTree
      tasks={TASKS}
      selectedId="a"
      onSelect={() => {}}
      focused={true}
      width={28}
      engineTabState={engineTabState}
    />
  )
}

function renderedSince(before: ReadonlyMap<string, number>): string[] {
  return IDS.filter((id) => renders.get(id) !== before.get(id))
}

test("an engine-state change on one row renders only that row", async () => {
  rowStatus.resetRowStatusForTests()
  const { frame } = await renderComponent(<Host />, { width: 28, height: 20 })
  await frame()
  expect(IDS.filter((id) => renders.has(id))).toEqual(IDS)

  const tabs = (state: TaskEngineState["state"], at: number) =>
    new Map([["tab-1", { state, at, tabId: "tab-1" } as TaskEngineState]])
  const first: TabStates = new Map([
    ["a", tabs("running", NOW)],
    ["b", tabs("running", NOW)],
    ["c", tabs("running", NOW)],
  ])
  act(() => setTabStates(first))
  await frame()

  const before = new Map(renders)
  act(() => setTabStates(new Map([...first, ["b", tabs("turn_complete", NOW + 1)]])))
  await frame()
  expect(renderedSince(before)).toEqual(["b"])

  const again = new Map(renders)
  act(() => setTabStates(new Map([...first, ["b", tabs("turn_complete", NOW + 1)], ["c", tabs("running", NOW + 2)]])))
  await frame()
  expect(renderedSince(again)).toEqual(["c"])
})
