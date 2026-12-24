/** @jsxImportSource @opentui/react */
import { afterEach, expect, test } from "bun:test"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { useState } from "react"
import { SidebarTree } from "../../src/tui-react/panes/sidebar/SidebarTree"
import { type RowStatusMap, resetRowStatusForTests } from "../../src/tui-react/workspace/sidebar/row-status-sync"
import { act, renderComponent, settle } from "./harness"

function task(id: string, over: Partial<Task> = {}): Task {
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
    ...over,
  }
}

afterEach(() => resetRowStatusForTests())

async function sidebar(tasks: readonly Task[], first: string) {
  const acted: string[] = []
  let open: (id: string) => void = () => {}
  function Host() {
    const [selectedId, setSelectedId] = useState(first)
    open = setSelectedId
    return (
      <SidebarTree
        tasks={tasks}
        selectedId={selectedId}
        onSelect={setSelectedId}
        focused={true}
        width={40}
        onDeleteRequest={(id) => acted.push(`delete ${id}`)}
        onRenameRequest={(id) => acted.push(`rename ${id}`)}
      />
    )
  }
  const view = await renderComponent(<Host />, { width: 40, height: 24 })
  const press = async (keys: string): Promise<string[]> => {
    acted.length = 0
    for (const key of keys) {
      await act(async () => {
        view.mockInput.typeText(key)
        await settle()
      })
    }
    return [...acted]
  }
  return { view, press, open: (id: string) => act(async () => open(id)) }
}

test("while the open session has no row, no other row is highlighted for delete or rename", async () => {
  const { press, open } = await sidebar([task("a"), task("b"), task("old", { archived: true })], "a")
  expect(await press("d")).toEqual(["delete a"])
  await open("old")
  expect(await press("dr")).toEqual([])
  expect(await press("jd")).toEqual(["delete a"])
  await open("b")
  expect(await press("d")).toEqual(["delete b"])
})

test("when the open session's row folds away the highlight goes with it, and comes back with the row", async () => {
  const asks = { a: { task: { kind: "needs-input", since: 1 }, tabs: {} } } as unknown as RowStatusMap
  resetRowStatusForTests(asks)
  const { view, press } = await sidebar([task("a"), task("b", { repo: "/repos/web" })], "a")
  const lines = (await view.frame()).split("\n")
  await view.mockMouse.click(
    3,
    lines.findIndex((line) => line.trim() === "rove"),
  )
  expect(await press("d")).toEqual(["delete a"])
  await act(async () => resetRowStatusForTests({}))
  expect(await view.frame()).not.toMatch(/^\s*a\s/m)
  expect(await press("d")).toEqual([])
  await act(async () => resetRowStatusForTests(asks))
  expect(await press("d")).toEqual(["delete a"])
})

test("the open session's row is in view when the sidebar appears in a short window, and after the window shrinks", async () => {
  const tasks = Array.from({ length: 14 }, (_, i) => task(`session-${i}`))
  const { view } = await sidebar(tasks, "session-13")
  await act(async () => void (await settle()))
  expect(await view.frame()).toContain("session-13")
  view.resize(40, 60)
  expect(await view.frame()).toContain("session-0")
  view.resize(40, 24)
  await act(async () => void (await settle()))
  expect(await view.frame()).toContain("session-13")
})
