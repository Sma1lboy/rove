/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { KanbanPage } from "../../src/bundled-mods/kanban/kanban-page"
import { act, isolateHome, renderComponent, settle, waitForFrameText } from "./harness"

isolateHome()

const REPO = "/repos/rove"
const STORY = { id: 1, title: "Retry loop", status: "open", created: "2026-08-01", body: "" }
const RIGHT = 2

function board() {
  const mutations: unknown[] = []
  const orchestrator = {
    listTasks: () => [],
    listIssueRepos: async () => [REPO],
    listIssues: async () => ({ repoRoot: REPO, exists: true, nextId: 99, issues: [STORY] }),
    activeTaskSignal: () => ({ get: () => null }),
    mutateIssue: async (_repo: string, op: unknown) => {
      mutations.push(op)
      return { repoRoot: REPO, exists: true, nextId: 99, issues: [STORY] }
    },
  } as never
  return { mutations, orchestrator }
}

async function mount() {
  const { mutations, orchestrator } = board()
  const handle = await renderComponent(
    <KanbanPage
      orchestrator={orchestrator}
      focused={true}
      onClose={() => {}}
      onStartChat={async () => {}}
      onOpenTask={() => {}}
    />,
    { width: 120, height: 40, providers: { dialog: true, kv: true, notifications: true } },
  )
  await settle()
  return { ...handle, mutations }
}

function lineOf(text: string, needle: string): number {
  const at = text.split("\n").findIndex((line) => line.includes(needle))
  expect(at).toBeGreaterThan(-1)
  return at
}

function columnOf(text: string, needle: string): number {
  const line = text.split("\n").find((entry) => entry.includes(needle)) ?? ""
  return line.indexOf(needle)
}

async function openMenu() {
  const handle = await mount()
  const before = await waitForFrameText(handle.frame, STORY.title, { timeoutMs: 2_000 })
  const row = lineOf(before, STORY.title)
  await act(async () => {
    await handle.mockMouse.click(columnOf(before, STORY.title), row, RIGHT)
  })
  await settle()
  return handle
}

test("right-clicking a card offers every status except the one it is already in", async () => {
  const { frame } = await openMenu()
  const shown = await waitForFrameText(frame, "status → in progress", { timeoutMs: 2_000 })
  expect(shown).toContain("status → in progress")
  expect(shown).toContain("status → hold")
  expect(shown).toContain("status → done")
  expect(shown).not.toContain("status → backlog")
})

test("picking a status writes it as a setStatus op", async () => {
  const { frame, mockInput, mutations } = await openMenu()
  act(() => mockInput.pressEnter())
  await settle()
  expect(mutations).toEqual([{ type: "setStatus", id: 1, status: "doing" }])
  expect(await frame()).not.toContain("status → in progress")
})

test("a right-click never falls through to the card's open handler", async () => {
  const { frame } = await openMenu()
  expect(await frame()).not.toContain("STATUS")
})
