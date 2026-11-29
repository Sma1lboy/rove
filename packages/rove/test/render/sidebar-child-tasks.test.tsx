/** @jsxImportSource @opentui/react */
/**
 * Child tasks in the real tree: nested under their parent with a marker for
 * where they run, and folded away behind a count, the most urgent state in the parent's one mark.
 */

import { afterEach, expect, test } from "bun:test"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { SidebarTree } from "../../src/tui-react/panes/sidebar/SidebarTree"
import { resetRowStatusForTests } from "../../src/tui-react/workspace/row-status-sync"
import { tabsByTask } from "../../src/tui-react/workspace/terminal-tabs-shared"
import { dotsGlyph, litDots } from "../../src/tui/lib/status-dots"
import { renderComponent, waitForFrameText } from "./harness"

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

const PARENT = toTaskId("parent")
const TASKS = [
  task("parent", { branch: "parent" }),
  task("shared", { title: "check types", parentTaskId: PARENT, sharesWorkspaceOf: PARENT }),
  task("own", { title: "port tree builder", parentTaskId: PARENT }),
]
const NOW = Date.now()

afterEach(() => {
  resetRowStatusForTests()
  tabsByTask.clear()
})

function lineWith(frame: string, needle: string): string {
  return frame.split("\n").find((line) => line.includes(needle)) ?? ""
}

test("a collapsed parent shows its child count, and one mark with the most urgent child's state", async () => {
  tabsByTask.clear()
  resetRowStatusForTests({
    shared: { task: { kind: "needs-input", since: NOW, state: "permission_needed" }, tabs: {} },
    own: { task: { kind: "running", since: NOW, state: "running" }, tabs: {} },
  })
  const { frame, mockMouse } = await renderComponent(
    <SidebarTree tasks={TASKS} selectedId="parent" onSelect={() => {}} focused={true} width={40} />,
    { width: 40, height: 16 },
  )
  const open = await waitForFrameText(frame, "check types")
  expect(lineWith(open, "check types")).toContain(dotsGlyph(litDots("waiting", 0)))
  expect(lineWith(open, "parent")).toContain("v")

  // Folding is a click on the parent's fold glyph.
  const parentLine = lineWith(open, "parent")
  await mockMouse.click(parentLine.indexOf("v"), open.split("\n").indexOf(parentLine), 0)

  const folded = await waitForFrameText(frame, "› 2")
  expect(folded).not.toContain("check types")
  expect(folded).not.toContain("port tree builder")
  const summary = lineWith(folded, "parent")
  // One mark after the count: the row's own dots, carrying the hidden children's state.
  expect(summary.trimEnd()).toMatch(/› 2 [\u2801-\u28ff][\u2800-\u28ff]$/)
})

test("a child that has children of its own truncates its title before the fold glyph", async () => {
  tabsByTask.clear()
  resetRowStatusForTests()
  const OWN = toTaskId("own")
  const tasks = [
    task("parent", { branch: "feat/parent" }),
    task("own", { title: "A very long child title that cannot fit", parentTaskId: PARENT }),
    task("grand", { title: "grandchild", parentTaskId: OWN }),
  ]
  const { frame } = await renderComponent(
    <SidebarTree tasks={tasks} selectedId="parent" onSelect={() => {}} focused={true} width={30} />,
    { width: 30, height: 16 },
  )
  const line = lineWith(await waitForFrameText(frame, "A very long"), "A very long")
  expect(line).toMatch(/…\s+v/)
})

test("each generation's title is indented two cells past its parent's", async () => {
  tabsByTask.clear()
  resetRowStatusForTests()
  const tasks = [...TASKS, task("grand", { title: "grandchild", parentTaskId: toTaskId("own") })]
  const { frame } = await renderComponent(
    <SidebarTree tasks={tasks} selectedId="parent" onSelect={() => {}} focused={true} width={40} />,
    { width: 40, height: 16 },
  )
  const open = await waitForFrameText(frame, "grandchild")
  const titleColumn = (title: string) => lineWith(open, title).indexOf(title)
  expect(titleColumn("port tree builder")).toBe(titleColumn("parent") + 2)
  expect(titleColumn("check types")).toBe(titleColumn("parent") + 2)
  expect(titleColumn("grandchild")).toBe(titleColumn("port tree builder") + 2)
  expect(open).not.toContain("▎")
})
