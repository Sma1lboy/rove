/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { execSync } from "node:child_process"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BranchPickerDialogView } from "../../src/tui-react/component/branch-picker-dialog"
import { NewTaskDialogView } from "../../src/tui-react/component/new-task-dialog/dialog"
import type { NewTaskInput } from "../../src/tui/component/new-task-dialog/state"
import { act, isolateHome, renderComponent, settle } from "./harness"

isolateHome()

function repo(...branches: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), "rove-branch-choice-"))
  execSync("git init -q -b main && git -c user.email=t@t -c user.name=t commit -q --allow-empty -m init", { cwd: dir })
  for (const branch of branches) execSync(`git branch ${branch}`, { cwd: dir })
  return dir
}

async function startAfterDown(leave: "enter" | "tab"): Promise<NewTaskInput | undefined> {
  let sent: NewTaskInput | undefined
  const { frame, mockInput } = await renderComponent(
    <NewTaskDialogView
      defaultRepo={repo("maintenance")}
      savedRepos={[]}
      onSubmit={(input) => {
        sent = input
      }}
      onCancel={() => {}}
    />,
    { width: 100, height: 64, providers: { kv: true, dialog: true } },
  )
  const press = async (key: () => void) => {
    act(key)
    await settle()
  }
  for (let i = 0; i < 12 && !(await frame()).includes("▸ main"); i++) await press(() => mockInput.pressTab())
  await press(() => mockInput.pressArrow("down"))
  expect(await frame()).toContain("▸ maintenance")
  await press(() => (leave === "enter" ? mockInput.pressEnter() : mockInput.pressTab()))
  await press(() => mockInput.pressEnter())
  return sent
}

test("a session starts from the branch the arrow keys chose, not the one already in the field", async () => {
  expect(await startAfterDown("enter")).toMatchObject({ baseRef: "maintenance" })
  expect(await startAfterDown("tab")).toMatchObject({ baseRef: "maintenance" })
})

test("a branch takes the new name as typed, even when it is part of another branch's name", async () => {
  let name = ""
  const { mockInput } = await renderComponent(
    <BranchPickerDialogView
      currentBranch=""
      repo={repo("login-page")}
      onSubmit={(value) => {
        name = value
      }}
      onCancel={() => {}}
    />,
    { width: 90, height: 36, providers: { dialog: true } },
  )
  await act(async () => {
    await mockInput.typeText("login")
  })
  await settle()
  act(() => mockInput.pressEnter())
  await settle()
  expect(name).toBe("login")
})
