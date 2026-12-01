/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { KanbanPage } from "../../src/bundled-plugins/kanban/kanban-page"
import { act, isolateHome, renderComponent, settle } from "./harness"

isolateHome()

const REPO = "/repos/rove"
const STORY = { id: 1, title: "Drop the retry loop", status: "open", created: "2026-08-01", body: "" }

function mountBoard() {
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

async function board() {
  const { mutations, orchestrator } = mountBoard()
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

test("the drawer's status choice reaches the store as a setStatus op", async () => {
  const { frame, mockInput, mutations } = await board()

  act(() => mockInput.pressArrow("right"))
  act(() => mockInput.pressEnter())
  await settle()
  expect(await frame()).toContain("STATUS")

  act(() => mockInput.pressTab())
  act(() => mockInput.pressTab())
  act(() => mockInput.pressTab())
  act(() => mockInput.pressTab())
  act(() => mockInput.pressArrow("right"))
  act(() => mockInput.pressEscape())
  await settle()

  expect(mutations).toEqual([{ type: "setStatus", id: 1, status: "doing" }])
})

test("closing the drawer without touching status writes nothing", async () => {
  const { frame, mockInput, mutations } = await board()
  act(() => mockInput.pressArrow("right"))
  act(() => mockInput.pressEnter())
  await settle()
  expect(await frame()).toContain("STATUS")

  act(() => mockInput.pressEscape())
  await settle()
  expect(mutations).toEqual([])
})
