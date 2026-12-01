/** @jsxImportSource @opentui/react */

import { afterEach, expect, test } from "bun:test"
import { execSync } from "node:child_process"
import { mkdirSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BranchPickerDialogView } from "../../src/tui-react/component/branch-picker-dialog"
import { NewTaskDialogView } from "../../src/tui-react/component/new-task-dialog/dialog"
import { PICKER_MAX_VISIBLE } from "../../src/tui/component/new-task-dialog/state"
import { act, renderComponent, settle, waitForFrameText } from "./harness"

const previousHome = process.env.ROVE_HOME_DIR
afterEach(() => {
  if (previousHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = previousHome
})

function repoWithBranches(count: number): string {
  const repo = mkdtempSync(join(tmpdir(), "rove-picker-"))
  execSync("git init -q -b main && git -c user.email=t@t -c user.name=t commit -q --allow-empty -m init", { cwd: repo })
  for (let i = 0; i < count; i++) execSync(`git branch feature/branch-name-${i}`, { cwd: repo })
  return repo
}

const branchRows = (frame: string): number =>
  frame.split("\n").filter((l) => /^\s+(▸ )?(main|feature\/)/.test(l)).length

test("the set-branch dialog shrinks its picker on a short terminal", async () => {
  const repo = repoWithBranches(20)
  async function rowsAt(height: number): Promise<{ rows: number; frame: string }> {
    const { frame } = await renderComponent(
      <BranchPickerDialogView currentBranch="" repo={repo} onSubmit={() => {}} onCancel={() => {}} />,
      { width: 100, height, providers: { dialog: true } },
    )
    const text = await frame()
    return { rows: branchRows(text), frame: text }
  }

  const short = await rowsAt(24)
  const tall = await rowsAt(40)
  expect(tall.rows).toBeGreaterThan(short.rows)
  expect(short.rows).toBeGreaterThanOrEqual(2)
  expect(short.frame).toContain("more")
  expect(tall.frame).toContain("more")
})

function dirWithChildren(count: number): string {
  const parent = mkdtempSync(join(tmpdir(), "rove-clonetab-"))
  for (let i = 0; i < count; i++) mkdirSync(join(parent, `child-${String(i).padStart(2, "0")}`))
  return parent
}

async function cloneTabFrame(height: number, parent: string): Promise<string> {
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-clonehome-"))
  const { frame, mockInput } = await renderComponent(
    <NewTaskDialogView
      defaultRepo={tmpdir()}
      savedRepos={[]}
      defaultCloneParent={`${parent}/`}
      onSubmit={() => {}}
      onCancel={() => {}}
    />,
    { width: 100, height, providers: { kv: true, dialog: true } },
  )
  act(() => mockInput.pressKey("]", { ctrl: true }))
  await settle()
  act(() => mockInput.pressTab())
  await settle()
  await act(async () => {
    await mockInput.typeText("c")
  })
  return await waitForFrameText(frame, "child-00/")
}

const dirRows = (frame: string): number => frame.split("\n").filter((l) => /child-\d\d\//.test(l)).length

test("the clone tab's parent-dir picker fits a 24-row terminal", async () => {
  const text = await cloneTabFrame(24, dirWithChildren(20))
  expect(text).toContain("Create")
  const shown = dirRows(text)
  expect(shown).toBeGreaterThanOrEqual(1)
  expect(shown).toBeLessThan(PICKER_MAX_VISIBLE)
  const hidden = Number(text.match(/↓ (\d+) more/)?.[1] ?? "0")
  expect(shown).toBe(2)
  expect(shown + hidden).toBe(20)
})
