/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { CollapsedRail } from "../../src/tui-react/panes/sidebar/collapsed-rail"
import { useSidebarGroups } from "../../src/tui-react/panes/sidebar/use-sidebar-groups"
import { tabsByTask as tabStore } from "../../src/tui-react/workspace/tabs/terminal-tabs-shared"
import { type TreeTab, buildTreeRows } from "../../src/tui/panes/sidebar/tree-core"
import { renderComponent } from "./harness"

function task(id: string, over: Partial<Task> = {}): Task {
  return {
    id: toTaskId(id),
    title: id,
    repo: "/work/api",
    branch: `feat/${id}`,
    worktreePath: `/wt/${id}`,
    kind: "task",
    status: "in_progress",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    ...over,
  }
}
const dir = (id: string, repo: string) => task(id, { kind: "dir", repo, branch: "", worktreePath: repo })

function seed(tabSpec: Record<string, readonly string[]>): ReadonlyMap<string, readonly TreeTab[]> {
  tabStore.clear()
  const map = new Map<string, readonly TreeTab[]>()
  for (const [taskId, tabIds] of Object.entries(tabSpec)) {
    tabStore.set(taskId, {
      tabs: tabIds.map((id, i) => ({ kind: "engine" as const, id, title: `tab ${i + 1}`, ordinal: i + 1 })),
      activeId: tabIds[0] ?? "tab-1",
      nextOrdinal: tabIds.length + 1,
    })
    map.set(
      taskId,
      tabIds.map((id) => ({ id, label: id })),
    )
  }
  return map
}

function FoldedRail(props: { tasks: readonly Task[] }) {
  const { groups } = useSidebarGroups({ tasks: props.tasks, kv: null })
  return (
    <box height={16} flexDirection="row">
      <CollapsedRail style="glyphs" groups={groups} selectedId={null} onSelect={() => {}} onExpand={() => {}} />
    </box>
  )
}

function dividersOf(frame: string): string[] {
  return frame
    .split("\n")
    .filter((line) => line.includes("─"))
    .map((line) => line.trim().replace(/─+$/, ""))
}

function treeHeads(tasks: readonly Task[], tabs: ReadonlyMap<string, readonly TreeTab[]>): string[] {
  return buildTreeRows({ tasks, tabsByTask: tabs })
    .filter((row) => row.kind === "project")
    .map((row) => (row.kind === "project" ? row.label : ""))
    .map((label) => (new Intl.Segmenter().segment(label.trim()).containing(0)?.segment ?? "·").toLowerCase())
}

async function railDividers(tasks: readonly Task[]): Promise<string[]> {
  const { frame } = await renderComponent(<FoldedRail tasks={tasks} />, { width: 8, height: 16 })
  return dividersOf(await frame())
}

const FIXTURES: ReadonlyArray<{
  name: string
  tasks: readonly Task[]
  tabs: Record<string, readonly string[]>
}> = [
  {
    name: "two projects interleaved in the store",
    tasks: [task("a1", { repo: "/work/api" }), task("b1", { repo: "/work/web" }), task("a2", { repo: "/work/api" })],
    tabs: { a1: ["tab-1"], b1: ["tab-1"], a2: ["tab-1"] },
  },
  {
    name: "a scratch session filed after a project",
    tasks: [
      task("a1", { repo: "/work/api" }),
      task("s1", { kind: "dir", repo: "/tmp/scratch", noProject: true, worktreePath: "/tmp/scratch", branch: "" }),
    ],
    tabs: { a1: ["tab-1"], s1: ["tab-1"] },
  },
  {
    name: "a task whose deletion is in flight",
    tasks: [
      task("keep", { repo: "/work/api" }),
      task("going", { repo: "/work/gone", deletion: { phase: "queued" } } as Partial<Task>),
    ],
    tabs: { keep: ["tab-1"], going: ["tab-1"] },
  },
  {
    name: "tabs that have never mounted since restart",
    tasks: [dir("m", "/work/api"), dir("n", "/work/web")],
    tabs: {},
  },
]

test.each([...FIXTURES])("the fold heads the same sections, in the same order — $name", async (fixture) => {
  const tabs = seed(fixture.tabs)
  expect(await railDividers(fixture.tasks)).toEqual(treeHeads(fixture.tasks, tabs))
})

test("the fold draws no cell for a routine session", async () => {
  const routine = task("r1", { repo: "/work/api", routine: { automationId: "nightly" } })
  seed({})
  const { frame } = await renderComponent(<FoldedRail tasks={[task("own", { repo: "/work/api" }), routine]} />, {
    width: 8,
    height: 16,
  })
  const text = await frame()
  expect(dividersOf(text)).toEqual(["a"])
  const rows = text.split("\n").filter((line) => line.trim().length > 0 && !line.includes("─") && !line.includes("›"))
  expect(rows).toHaveLength(1)
})
