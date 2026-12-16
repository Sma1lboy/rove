/** @jsxImportSource @opentui/react */
import { afterAll, afterEach, beforeEach, expect, setSystemTime, test } from "bun:test"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { SidebarTree } from "../../src/tui-react/panes/sidebar/SidebarTree"
import { resetRowStatusForTests } from "../../src/tui-react/workspace/sidebar/row-status-sync"
import { tabsByTask } from "../../src/tui-react/workspace/tabs/terminal-tabs-shared"
import { dotsGlyph, litDots } from "../../src/tui/lib/status-dots"
import { renderComponent } from "./harness"

const WORKING = Array.from({ length: 6 }, (_, step) => dotsGlyph(litDots("working", step * 160)))
beforeEach(() => setSystemTime(new Date(1760000000150)))
afterAll(() => setSystemTime())

function sibling(id: string): Task {
  return {
    id: toTaskId(id),
    title: "(new task)",
    repo: "/repos/rove",
    branch: "",
    worktreePath: "",
    kind: "task",
    status: "in_progress",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
  } as Task
}

const SIBLINGS = [sibling("s1"), sibling("s2"), sibling("s3")]

function jobs(ids: readonly string[]): void {
  resetRowStatusForTests(
    Object.fromEntries(
      SIBLINGS.map((task) => [
        task.id,
        {
          task: ids.includes(task.id)
            ? { kind: "busy" as const, reason: "job" as const, since: 1 }
            : { kind: "idle" as const, since: 0 },
          tabs: {},
        },
      ]),
    ),
  )
}

afterEach(() => resetRowStatusForTests())

function spinnerCells(frame: string): number {
  return frame.split("\n").filter((line) => WORKING.some((glyph) => line.includes(glyph))).length
}

test("every materializing sibling shows a spinner, with no tab row anywhere", async () => {
  tabsByTask.clear()
  jobs(["s1", "s2", "s3"])
  const { frame } = await renderComponent(
    <SidebarTree tasks={SIBLINGS} selectedId="s1" onSelect={() => {}} focused={true} width={30} />,
    { width: 30, height: 20 },
  )
  const text = await frame()

  expect(text.split("(new task)").length - 1).toBe(3)
  expect(tabsByTask.size).toBe(0)
  expect(spinnerCells(text)).toBe(3)
})

test("only the tasks WITH a job spin — a sibling that finished stops", async () => {
  tabsByTask.clear()
  jobs(["s2"])
  const { frame } = await renderComponent(
    <SidebarTree tasks={SIBLINGS} selectedId="s1" onSelect={() => {}} focused={true} width={30} />,
    { width: 30, height: 20 },
  )
  expect(spinnerCells(await frame())).toBe(1)
})

test("the client's own engine activity lights nothing: only the daemon's row status does", async () => {
  tabsByTask.clear()
  const { frame } = await renderComponent(
    <SidebarTree
      tasks={SIBLINGS}
      selectedId="s1"
      onSelect={() => {}}
      focused={true}
      width={30}
      engineState={new Map([["s1", { state: "running" as const, at: 1_760_000_000_000 }]])}
    />,
    { width: 30, height: 20 },
  )
  expect(spinnerCells(await frame())).toBe(0)
})

test("a materializing row shows how far its checkout got, beside the spinner", async () => {
  tabsByTask.clear()
  jobs(["s1", "s2"])
  const { frame } = await renderComponent(
    <SidebarTree
      tasks={SIBLINGS}
      selectedId="s1"
      onSelect={() => {}}
      focused={true}
      width={30}
      taskJobs={new Map([["s1", { kind: "ensureWorktree" as const, progress: 42 }]])}
    />,
    { width: 30, height: 20 },
  )
  const text = await frame()
  const row = text.split("\n").find((line) => line.includes("42%")) ?? ""
  expect(spinnerCells(row)).toBe(1)
  expect(text.split("%").length - 1).toBe(1)
})
