/** @jsxImportSource @opentui/react */
import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { TaskEngineState } from "@sma1lboy/rove-client/client/remote-orchestrator-payloads.ts"
import { KanbanPage } from "../../src/bundled-mods/kanban/kanban-page"
import { setTransparentBackground } from "../../src/tui-react/context/theme"
import { act, renderComponent, settle } from "./harness"

const REPO = "/repos/rove"

const previousHome = process.env.ROVE_HOME_DIR
beforeEach(() => {
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-kanban-columns-"))
})
afterEach(() => {
  if (previousHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = previousHome
  setTransparentBackground(true)
})

function issue(id: number, over: Record<string, unknown> = {}) {
  return { id, title: `story-${id}`, status: "open", created: "2026-08-01", body: "", ...over }
}

function orchestrator(
  issues: readonly unknown[],
  tasks: readonly unknown[] = [
    { id: "T1", repo: REPO },
    { id: "T2", repo: REPO },
  ],
) {
  return {
    listTasks: () => tasks,
    listIssueRepos: async () => [REPO],
    listIssues: async () => ({ repoRoot: REPO, exists: true, nextId: 99, issues }),
    activeTaskSignal: () => ({ get: () => null }),
  } as never
}

async function board(
  issues: readonly unknown[],
  engineStates?: ReadonlyMap<string, TaskEngineState>,
  tasks?: readonly unknown[],
  size = { width: 120, height: 30 },
) {
  const { frame } = await renderComponent(
    <KanbanPage
      orchestrator={tasks ? orchestrator(issues, tasks) : orchestrator(issues)}
      focused={true}
      onClose={() => {}}
      onStartChat={async () => {}}
      onOpenTask={() => {}}
      {...(engineStates ? { engineStates } : {})}
    />,
    { ...size, providers: { dialog: true, kv: true, notifications: true } },
  )
  await settle()
  return await frame()
}

test("h / l cycle projects on an empty board like the arrows", async () => {
  const twoRepos = {
    listTasks: () => [],
    listIssueRepos: async () => ["/repos/a", "/repos/b"],
    listIssues: async (repoRoot: string) => ({ repoRoot, exists: true, nextId: 1, issues: [] }),
    activeTaskSignal: () => ({ get: () => null }),
  } as never
  const { frame, mockInput } = await renderComponent(
    <KanbanPage
      orchestrator={twoRepos}
      focused={true}
      onClose={() => {}}
      onStartChat={async () => {}}
      onOpenTask={() => {}}
    />,
    { width: 120, height: 30, providers: { dialog: true, kv: true, notifications: true } },
  )
  await settle()
  expect(await frame()).toContain("1/2")
  act(() => mockInput.pressKey("l"))
  expect(await frame()).toContain("2/2")
  act(() => mockInput.pressKey("h"))
  expect(await frame()).toContain("1/2")
})

test("a linked hold story renders under Hold, not In progress", async () => {
  const text = await board([issue(1, { status: "hold", taskId: "T1" }), issue(2, { taskId: "T2" })])
  expect(text).toContain("Hold")
  const parkedCol = text.indexOf("Hold")
  const doneCol = text.indexOf("Done")
  expect(parkedCol).toBeGreaterThan(text.indexOf("In progress"))
  expect(doneCol).toBeGreaterThan(parkedCol)
})

test("a blocked card's column header reports how many need you", async () => {
  const states = new Map<string, TaskEngineState>([["T2", { state: "permission_needed", at: 1 }]])
  const text = await board([issue(1, { taskId: "T1" }), issue(2, { taskId: "T2" })], states)
  expect(text).toContain("need you")
  const quiet = await board([issue(1, { taskId: "T1" })], new Map([["T1", { state: "running", at: 1 }]]))
  expect(quiet).not.toContain("need you")
})

test("a card linked to a task the index does not have renders in Backlog", async () => {
  const text = await board([issue(1, { taskId: "T1" }), issue(2, { taskId: "GONE" })], undefined, [
    { id: "T1", repo: REPO },
  ])
  const backlog = text.indexOf("Backlog")
  const inProgress = text.indexOf("In progress")
  const columnOf = (title: string) => {
    const row = text.split("\n").find((line) => line.includes(title)) ?? ""
    return row.indexOf(title) < inProgress - backlog + 4 ? "backlog" : "in_progress"
  }
  expect(columnOf("story-2")).toBe("backlog")
  expect(columnOf("story-1")).toBe("in_progress")
})

test("a card is see-through in transparent mode and solid outside it", async () => {
  const cardBackgrounds = async (): Promise<string[]> => {
    const { spans } = await renderComponent(
      <KanbanPage
        orchestrator={orchestrator([issue(1)])}
        focused={true}
        onClose={() => {}}
        onStartChat={async () => {}}
        onOpenTask={() => {}}
      />,
      { width: 120, height: 30, providers: { dialog: true, kv: true, notifications: true } },
    )
    await settle()
    const captured = await spans()
    const seen = captured.lines
      .flatMap((line) => line.spans)
      .filter((span) => span.text.includes("story-1"))
      .map((span) => String(span.bg))
    return [...new Set(seen)]
  }

  setTransparentBackground(true)
  const transparent = await cardBackgrounds()
  expect(transparent).toHaveLength(1)
  expect(transparent[0]).toContain("0.00)")

  setTransparentBackground(false)
  const opaque = await cardBackgrounds()
  expect(opaque).toHaveLength(1)
  expect(opaque[0]).toContain("1.00)")
})

test("r refetches the board", async () => {
  let fetches = 0
  const orch = {
    listTasks: () => [{ repo: REPO }],
    listIssueRepos: async () => [REPO],
    listIssues: async () => {
      fetches += 1
      return { repoRoot: REPO, exists: true, nextId: 9, issues: [issue(1)] }
    },
    activeTaskSignal: () => ({ get: () => null }),
  } as never
  const { mockInput } = await renderComponent(
    <KanbanPage
      orchestrator={orch}
      focused={true}
      onClose={() => {}}
      onStartChat={async () => {}}
      onOpenTask={() => {}}
    />,
    { width: 120, height: 30, providers: { dialog: true, kv: true, notifications: true } },
  )
  await settle()
  const before = fetches
  mockInput.typeText("r")
  await settle()
  expect(fetches).toBeGreaterThan(before)
})

test("narrow board shows a lane strip and only the selected lane's cards", async () => {
  const { frame } = await renderComponent(
    <KanbanPage
      orchestrator={orchestrator([issue(1), issue(2, { taskId: "T2" })])}
      focused={true}
      onClose={() => {}}
      onStartChat={async () => {}}
      onOpenTask={() => {}}
    />,
    { width: 60, height: 34, providers: { dialog: true, kv: true, notifications: true } },
  )
  await settle()
  const text = await frame()
  expect(text).toContain("Backlog (1)")
  expect(text).toContain("In progress (1)")
  expect(text).toContain("Done (0)")
  expect(text).toContain("story-1")
  expect(text).not.toContain("story-2")
})

test.each([
  { width: 90, height: 30 },
  { width: 120, height: 30 },
  { width: 60, height: 20 },
])(
  "a full backlog scrolls inside its column at $width by $height; no header or card title is squeezed out",
  async (size) => {
    const text = await board(
      Array.from({ length: 12 }, (_, i) => issue(i + 1, { body: "several words of story\n".repeat(6) })),
      undefined,
      undefined,
      size,
    )
    for (const line of ["Kanban", "rove", "Backlog (12)", "story-", "2026-08-01"]) expect(text).toContain(line)
  },
)
