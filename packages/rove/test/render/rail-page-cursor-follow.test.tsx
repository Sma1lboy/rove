/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { createStateCell } from "@sma1lboy/rove-core/lib/external-store.ts"
import { KanbanPage } from "../../src/bundled-plugins/kanban/kanban-page"
import { AutomationsPage } from "../../src/tui-react/component/automations-page"
import { act, isolateHome, renderComponent, waitForFrameText } from "./harness"

isolateHome()

const ONLINE = createStateCell("online")
const REPO = "/x/rove"

function routine(index: number) {
  return {
    id: `a${index}`,
    name: `routine-${String(index).padStart(2, "0")}`,
    repo: REPO,
    prompt: `prompt ${index}`,
    schedule: "0 9 * * *",
    enabled: true,
    nextRunAt: new Date(Date.now() + 3_600_000).toISOString(),
    missedRunGraceMinutes: 60,
    createdAt: "2026-07-01T00:00:00Z",
    updatedAt: "2026-07-01T00:00:00Z",
  }
}

function orchestrator(automations: readonly unknown[], runs: readonly unknown[] = []) {
  return {
    connectionStateSignal: () => ONLINE,
    listAutomations: async () => ({ automations, keepsDaemonAlive: true }),
    automationRuns: async () => ({ runs }),
    listTasks: () => [{ repo: REPO }],
  } as never
}

test("the routines cursor scrolls into view instead of walking off the page", async () => {
  const { frame, mockInput } = await renderComponent(
    <AutomationsPage
      orchestrator={orchestrator(Array.from({ length: 12 }, (_, i) => routine(i + 1)))}
      focused={true}
      onClose={() => {}}
    />,
    { width: 74, height: 24, providers: { dialog: true, notifications: true } },
  )
  expect(await waitForFrameText(frame, "routine-01")).not.toContain("routine-11")

  await act(() => mockInput.typeText("j".repeat(10)))

  const after = await waitForFrameText(frame, "prompt 11")
  expect(after).toContain("prompt 11")
  expect(after).toContain("routine-11")
})

test("enter opens the latest run's task, not an older run that happened to make one", async () => {
  const opened: string[] = []
  const { frame, mockInput } = await renderComponent(
    <AutomationsPage
      orchestrator={orchestrator(
        [routine(1)],
        [
          { id: "r2", runNumber: 2, status: "skipped_precheck", at: "2026-07-02T00:00:00Z" },
          { id: "r1", runNumber: 1, status: "dispatched", at: "2026-07-01T00:00:00Z", taskId: "STALE" },
        ],
      )}
      focused={true}
      onClose={() => {}}
      onOpenTask={(id) => opened.push(id)}
    />,
    { width: 74, height: 20, providers: { dialog: true, notifications: true } },
  )
  await waitForFrameText(frame, "· #2")
  act(() => mockInput.pressEnter())
  expect(opened).toEqual([])
})

test("enter follows the latest run when it did make a task", async () => {
  const opened: string[] = []
  const { frame, mockInput } = await renderComponent(
    <AutomationsPage
      orchestrator={orchestrator(
        [routine(1)],
        [
          { id: "r2", runNumber: 2, status: "dispatched", at: "2026-07-02T00:00:00Z", taskId: "LATEST" },
          { id: "r1", runNumber: 1, status: "dispatched", at: "2026-07-01T00:00:00Z", taskId: "STALE" },
        ],
      )}
      focused={true}
      onClose={() => {}}
      onOpenTask={(id) => opened.push(id)}
    />,
    { width: 74, height: 20, providers: { dialog: true, notifications: true } },
  )
  await waitForFrameText(frame, "· #2")
  act(() => mockInput.pressEnter())
  expect(opened).toEqual(["LATEST"])
})

function issue(id: number) {
  return { id, title: `story-${id}`, status: "open", created: "2026-08-01", body: "" }
}

function boardOrchestrator() {
  return {
    listTasks: () => [{ id: "T1", repo: REPO }],
    listIssueRepos: async () => [REPO],
    listIssues: async () => ({ repoRoot: REPO, exists: true, nextId: 9, issues: [issue(1), issue(2)] }),
    activeTaskSignal: () => ({ get: () => null }),
  } as never
}

async function boardFrame(width: number): Promise<string> {
  const { frame } = await renderComponent(
    <KanbanPage
      orchestrator={boardOrchestrator()}
      focused={true}
      onClose={() => {}}
      onStartChat={async () => {}}
      onOpenTask={() => {}}
    />,
    { width, height: 30, providers: { dialog: true, kv: true, notifications: true } },
  )
  return await waitForFrameText(frame, "story-1")
}

test("the board collapses to one lane when four would leave the cards unreadable", async () => {
  const narrow = await boardFrame(80)
  expect(narrow).toContain("Backlog")
  expect(narrow).toContain("Done")
  expect(narrow).toContain("story-1")

  const wide = await boardFrame(140)
  expect(wide).toContain("Backlog (2)")
  expect(wide).toContain("In progress (0)")
  expect(wide).toContain("Parked (0)")
  expect(wide).toContain("Done (0)")
})
