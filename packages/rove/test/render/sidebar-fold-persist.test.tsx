/** @jsxImportSource @opentui/react */

import { afterEach, beforeEach, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { SidebarTree } from "../../src/tui-react/panes/sidebar/SidebarTree"
import { COLLAPSED_TASKS_KEY } from "../../src/tui-react/panes/sidebar/use-tree-state"
import { type RowStatusMap, resetRowStatusForTests } from "../../src/tui-react/workspace/sidebar/row-status-sync"
import { tabsByTask } from "../../src/tui-react/workspace/tabs/terminal-tabs-shared"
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
const TASKS = [task("parent"), task("kid", { title: "check types", parentTaskId: PARENT })]

let home: string
let savedHome: string | undefined

beforeEach(() => {
  savedHome = process.env.ROVE_HOME_DIR
  home = fs.mkdtempSync(path.join(os.tmpdir(), "rove-fold-"))
  process.env.ROVE_HOME_DIR = home
})

afterEach(() => {
  resetRowStatusForTests()
  tabsByTask.clear()
  if (savedHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = savedHome
  fs.rmSync(home, { recursive: true, force: true })
})

const mount = (tasks: readonly Task[] = TASKS) =>
  renderComponent(<SidebarTree tasks={tasks} selectedId="parent" onSelect={() => {}} focused={true} width={40} />, {
    width: 40,
    height: 30,
    providers: { kv: true },
  })

type Mounted = Awaited<ReturnType<typeof mount>>

const statePath = () => path.join(home, ".config", "rove", "state.json")
const readState = async () => (fs.existsSync(statePath()) ? fs.readFileSync(statePath(), "utf8") : "")

async function foldRow(view: Mounted, title: string, child: string): Promise<void> {
  const open = await waitForFrameText(view.frame, child)
  const lines = open.split("\n")
  const line = lines.find((l) => l.includes(title) && l.includes("v")) ?? ""
  await view.mockMouse.click(line.indexOf("v"), lines.indexOf(line), 0)
  expect(await view.frame()).not.toContain(child)
}

test("a folded parent is still folded after a restart", async () => {
  const first = await mount()
  const open = await waitForFrameText(first.frame, "check types")
  const line = open.split("\n").find((l) => l.includes("parent")) ?? ""
  await first.mockMouse.click(line.indexOf("v"), open.split("\n").indexOf(line), 0)
  expect(await first.frame()).not.toContain("check types")
  await waitForFrameText(readState, COLLAPSED_TASKS_KEY)
  first.destroy()

  const second = await mount()
  expect(await waitForFrameText(second.frame, "parent")).not.toContain("check types")
})

test("folds made in two windows both survive a restart", async () => {
  const OTHER = toTaskId("other")
  const tasks = [...TASKS, task("other"), task("kid2", { title: "run lint", parentTaskId: OTHER })]
  const left = await mount(tasks)
  const right = await mount(tasks)
  await foldRow(left, "parent", "check types")
  await waitForFrameText(readState, '"parent"')
  await foldRow(right, "other", "run lint")
  await waitForFrameText(readState, '"other"')
  left.destroy()
  right.destroy()

  const fresh = await mount(tasks)
  const frame = await waitForFrameText(fresh.frame, "other")
  expect(frame).not.toContain("check types")
  expect(frame).not.toContain("run lint")
})

test("a folded workspace lists only sessions that wait for you or broke, each under its parent", async () => {
  const at = (kind: string, extra = {}) => ({ task: { kind, since: 1, ...extra }, tabs: {} })
  resetRowStatusForTests({
    asks: at("needs-input"),
    broke: at("attention", { reason: "error" }),
    resumes: at("attention", { reason: "rate_limited", autoResumes: true }),
    works: at("running"),
    finished: at("unseen"),
  } as unknown as RowStatusMap)
  const view = await mount([
    task("parent"),
    task("asks", { parentTaskId: PARENT }),
    ...["broke", "resumes", "works", "finished"].map((id) => task(id)),
  ])
  const lines = (await waitForFrameText(view.frame, "finished")).split("\n")
  const y = lines.findIndex((line) => line.trim() === "rove")
  await view.mockMouse.click((lines[y] ?? "").indexOf("rove"), y, 0)
  const folded = await view.frame()
  expect(["parent", "asks", "broke"].map((title) => folded.includes(title))).toEqual([true, true, true])
  expect(["resumes", "works", "finished"].map((title) => folded.includes(title))).toEqual([false, false, false])
  expect(folded.indexOf("parent")).toBeLessThan(folded.indexOf("asks"))
})
