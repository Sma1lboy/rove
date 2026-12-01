/** @jsxImportSource @opentui/react */

import { afterEach, expect, test } from "bun:test"
import { execSync } from "node:child_process"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { AdoptableWorktree } from "@sma1lboy/rove-core/types/worktree.ts"
import { NewTaskDialogView } from "../../src/tui-react/component/new-task-dialog/dialog"
import { type RenderHandle, act, renderComponent, settle, waitForFrameText } from "./harness"

const previousHome = process.env.ROVE_HOME_DIR
afterEach(() => {
  if (previousHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = previousHome
})

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), "rove-adopt-"))
  execSync("git init -q -b main && git -c user.email=t@t -c user.name=t commit -q --allow-empty -m init", { cwd: dir })
  return dir
}

const WORKTREES: readonly AdoptableWorktree[] = [
  {
    path: "/tmp/wt/alpha",
    branch: "feature/alpha",
    head: "a1b2c3d",
    dirty: false,
    roveManaged: true,
    lastActivityMs: 2,
  },
  { path: "/tmp/wt/beta", branch: "feature/beta", head: "d4e5f6a", dirty: true, roveManaged: false, lastActivityMs: 1 },
]

async function onAdoptTab(dir: string): Promise<RenderHandle> {
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-adopthome-"))
  const handle = await renderComponent(
    <NewTaskDialogView
      defaultRepo={dir}
      savedRepos={[]}
      discoverAdoptable={async () => WORKTREES}
      onSubmit={() => {}}
      onCancel={() => {}}
    />,
    { width: 100, height: 44, providers: { kv: true, dialog: true } },
  )
  await act(async () => {
    handle.mockInput.pressKey("]", { ctrl: true })
  })
  await settle()
  await act(async () => {
    handle.mockInput.pressKey("]", { ctrl: true })
  })
  await waitForFrameText(handle.frame, "feature/beta")
  return handle
}

test("the tab lists the discovered worktrees behind a framed, capitalised filter", async () => {
  const { frame } = await onAdoptTab(repo())
  const text = await frame()
  expect(text).toContain("Adopt Worktree")
  expect(text).toContain("FILTER (PATH GLOB)")
  expect(text).toContain("╭")
  expect(text).not.toContain("┌")
  expect(text).toContain("feature/alpha")
  expect(text).toContain("feature/beta")
  expect(text).toContain("[ ]")
  expect(text).toContain("dirty")
  expect(text).toContain("external")
})

test("enter on the cursor row selects it, and the hint counts what is selected", async () => {
  const { frame, mockInput } = await onAdoptTab(repo())
  expect(await frame()).toContain("enter select")
  await act(async () => {
    mockInput.pressEnter()
  })
  await settle()
  const text = await frame()
  expect(text).toContain("[x]")
  expect(text).toContain("1")
})
