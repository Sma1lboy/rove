/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { WorktreesPage } from "../../src/tui-react/component/worktrees-page"
import { act, renderComponent, settle, waitForFrameText } from "./harness"

const ROW = {
  repo: "/x/rove",
  path: "/x/wt/feature-a",
  branch: "feature-a",
  head: "abc1234",
  dirty: false,
  roveManaged: true,
  lastActivityMs: 0,
  createdAtMs: 0,
  branchOnRemote: false,
  verdict: "fresh",
  verdictReason: "fresh",
}

function orchestrator(removeWorktree: (path: string, force: boolean) => Promise<void>) {
  return {
    listWorktrees: async () => [{ repo: "/x/rove", worktrees: [ROW] }],
    listTasks: () => [],
    removeWorktree,
  } as never
}

async function until(check: () => boolean, timeoutMs = 3_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!check() && Date.now() < deadline) await settle(25)
}

async function confirmDelete(
  frame: () => Promise<string>,
  mockInput: { typeText: (text: string) => void; pressArrow: (dir: "right") => void; pressEnter: () => void },
): Promise<void> {
  await waitForFrameText(frame, "feature-a")
  await act(async () => mockInput.typeText("d"))
  await waitForFrameText(frame, "Delete worktree?")
  await act(async () => mockInput.pressArrow("right"))
  await act(async () => mockInput.pressEnter())
}

test("landing a Git worktree row finds the task saved with Windows native separators", async () => {
  const preflights: string[] = []
  const orch = Object.assign(
    orchestrator(async () => {}),
    {
      listWorktrees: async () => [
        { repo: "C:/Projects/demo", worktrees: [{ ...ROW, path: "C:/worktrees/feature-a" }] },
      ],
      listTasks: () => [{ id: "windows-task", worktreePath: "C:\\worktrees\\feature-a" }],
      landPreflight: async (taskId: string) => {
        preflights.push(taskId)
        return { refusal: "MAIN_CHECKOUT_DIRTY" }
      },
    },
  )
  const { frame, mockInput } = await renderComponent(<WorktreesPage orchestrator={orch} onClose={() => {}} />, {
    width: 70,
    height: 20,
    providers: { dialog: true, notifications: true },
  })
  await waitForFrameText(frame, "feature-a")
  mockInput.typeText("l")
  await until(() => preflights.length > 0)
  expect(preflights).toEqual(["windows-task"])
})

test("the row disappears before the daemon delete resolves", async () => {
  let release = (): void => {}
  const pending = new Promise<void>((r) => {
    release = r
  })
  const { frame, mockInput } = await renderComponent(
    <WorktreesPage orchestrator={orchestrator(() => pending)} onClose={() => {}} />,
    { width: 70, height: 20, providers: { dialog: true, notifications: true } },
  )
  await confirmDelete(frame, mockInput)

  expect(await frame()).not.toContain("feature-a")
  release()
})

test("a failed delete puts the row back", async () => {
  let removes = 0
  const remove = (): Promise<void> => {
    removes++
    return Promise.reject(new Error("boom"))
  }
  const { frame, mockInput } = await renderComponent(
    <WorktreesPage orchestrator={orchestrator(remove)} onClose={() => {}} />,
    { width: 70, height: 20, providers: { dialog: true, notifications: true } },
  )
  await confirmDelete(frame, mockInput)
  await until(() => removes > 0)
  await act(async () => {})
  expect(await frame()).toContain("feature-a")
})

test("a gitignored-work refusal opens the force re-prompt, naming the paths", async () => {
  const calls: boolean[] = []
  const remove = (_path: string, force: boolean): Promise<void> => {
    calls.push(force)
    return force
      ? Promise.resolve()
      : Promise.reject(
          new Error("DIRTY_WORKTREE: /x/wt/feature-a has gitignored work git status cannot see: HANDOFF.md"),
        )
  }
  const { frame, mockInput } = await renderComponent(
    <WorktreesPage orchestrator={orchestrator(remove)} onClose={() => {}} />,
    { width: 70, height: 24, providers: { dialog: true, notifications: true } },
  )
  await confirmDelete(frame, mockInput)

  const forcePrompt = await waitForFrameText(frame, "Force delete")
  expect(forcePrompt).toContain("HANDOFF.md")

  await act(async () => mockInput.pressArrow("right"))
  await act(async () => mockInput.pressEnter())
  await until(() => calls.length === 2)
  expect(calls).toEqual([false, true])
})

test("a path too long for the window is shortened, never run into the date", async () => {
  const orch = Object.assign(
    orchestrator(async () => {}),
    {
      listWorktrees: async () => [
        {
          repo: "/x/rove",
          worktrees: [{ ...ROW, path: `/x/${"deep/".repeat(14)}feature-a`, createdAtMs: Date.now() - 5 * 60_000 }],
        },
      ],
    },
  )
  const { frame } = await renderComponent(<WorktreesPage orchestrator={orch} onClose={() => {}} />, {
    width: 60,
    height: 20,
    providers: { dialog: true, notifications: true },
  })
  expect(await waitForFrameText(frame, "created")).toMatch(/feature-a {2,}created .*5m/)
})
