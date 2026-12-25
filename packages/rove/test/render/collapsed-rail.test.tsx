/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { CollapsedRail } from "../../src/tui-react/panes/sidebar/collapsed-rail"
import { buildSidebarGroups } from "../../src/tui/panes/sidebar/project-groups"
import { renderComponent } from "./harness"

function Rail(props: Parameters<typeof CollapsedRail>[0]) {
  return (
    <box height={10} flexDirection="row">
      <CollapsedRail {...props} />
    </box>
  )
}

function task(id: string, title: string): Task {
  return {
    id,
    title,
    repo: "/repo",
    branch: title.split(" ")[0] ?? "",
    worktreePath: "/repo",
    status: "backlog",
    kind: "task",
    createdAt: "2026-09-18T00:00:00.000Z",
    updatedAt: "2026-09-18T00:00:00.000Z",
  } as Task
}

const TASKS = [task("t1", "Visual Fixture"), task("t2", "fix completions"), task("t3", "sidebar collapse")]

function groupsOf(tasks: readonly Task[]) {
  return buildSidebarGroups({ tasks, tabsByTask: new Map() })
}

function railProps(over: Partial<Parameters<typeof CollapsedRail>[0]> = {}) {
  return {
    style: "glyphs" as const,
    groups: groupsOf(TASKS),
    selectedId: "t1",
    onSelect: () => {},
    onExpand: () => {},
    ...over,
  }
}

test("clicking a row selects that task, not whichever row the strip starts at", async () => {
  const picked: string[] = []
  const { frame, mockMouse } = await renderComponent(
    <Rail {...railProps({ style: "initials", onSelect: (id: string) => picked.push(id) })} />,
    { width: 10, height: 10 },
  )
  const text = await frame()
  const row = text.split("\n").findIndex((line) => line.includes("fc"))

  await mockMouse.click(1, row)
  expect(picked).toEqual(["t2"])
})

test("the initials fold keeps two letters of the title beside the state", async () => {
  const { frame } = await renderComponent(<Rail {...railProps({ style: "initials" })} />, {
    width: 10,
    height: 10,
  })
  const text = await frame()

  expect(text).toContain("VF")
  expect(text).toContain("fc")
})

test("a title in wide characters keeps to the fold's two cells", async () => {
  const tasks = [task("w1", "修复登录"), task("w2", "sidebar collapse")]
  const { frame } = await renderComponent(<Rail {...railProps({ style: "initials", groups: groupsOf(tasks) })} />, {
    width: 12,
    height: 10,
  })
  const text = await frame()

  expect(text).toContain("修")
  expect(text).not.toContain("复")
  expect(text).toContain("sc")
})

function repoTask(id: string, title: string, repo: string): Task {
  return { ...task(id, title), repo } as Task
}

test.each(["hairline", "glyphs", "initials"] as const)(
  "project headings fit the %s fold, including wide project initials",
  async (style) => {
    const tasks = [repoTask("a", "one", "/work/rove"), repoTask("b", "two", "/work/中文")]
    const { frame } = await renderComponent(<Rail {...railProps({ style, groups: groupsOf(tasks) })} />, {
      width: 12,
      height: 10,
    })
    const lines = (await frame()).split("\n")
    expect(lines[1]).toContain("r─")
    expect(lines[3]).toContain("中")
    expect(lines[4]?.trim().length).toBeGreaterThan(0)
  },
)

test("a child task folds under its parent with its marker", async () => {
  const child = (id: string, title: string, over: Partial<Task>): Task =>
    ({ ...task(id, title), parentTaskId: "t1", ...over }) as Task
  const tasks = [
    task("t1", "Visual Fixture"),
    child("k1", "shared kid", { sharesWorkspaceOf: "t1" } as Partial<Task>),
    child("k2", "own kid", {}),
    task("t2", "fix completions"),
  ]
  const { frame } = await renderComponent(<Rail {...railProps({ groups: groupsOf(tasks) })} />, {
    width: 10,
    height: 10,
  })
  const rows = (await frame()).split("\n").slice(2, 6)
  const shape = rows.map((line) => [line.search(/\S/), line.includes("⑂") ? "⑂" : line.includes("⎇") ? "⎇" : ""])
  expect(shape).toEqual([
    [0, ""],
    [2, "⑂"],
    [2, "⎇"],
    [1, ""],
  ])
})
