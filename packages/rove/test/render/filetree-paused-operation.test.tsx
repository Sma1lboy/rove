/** @jsxImportSource @opentui/react */
/** Files header: a merge stopped on conflicts says so, and the note leaves once the merge is aborted. */

import { expect, test } from "bun:test"
import { execSync } from "node:child_process"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { FileTree } from "../../src/tui-react/panes/filetree/FileTree"
import { act, renderComponent, waitForFrameText } from "./harness"

const git = (cwd: string, cmd: string) =>
  execSync(`git -c user.email=t@t -c user.name=t ${cmd}`, { cwd, stdio: "pipe" })

function conflictedRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "rove-file-paused-"))
  git(dir, "init -q -b main")
  writeFileSync(join(dir, "a.txt"), "base\n")
  git(dir, "add -A")
  git(dir, "commit -q -m base")
  git(dir, "checkout -q -b side")
  writeFileSync(join(dir, "a.txt"), "side\n")
  git(dir, "commit -q -am side")
  git(dir, "checkout -q main")
  writeFileSync(join(dir, "a.txt"), "main\n")
  git(dir, "commit -q -am main")
  expect(() => git(dir, "merge -q side")).toThrow()
  return dir
}

test("a paused merge shows in the Files header until it is aborted", async () => {
  const dir = conflictedRepo()
  const h = await renderComponent(<FileTree worktreePath={dir} onOpenFile={() => {}} focused={true} paneWidth={60} />, {
    width: 60,
    height: 20,
  })
  await waitForFrameText(h.frame, "merge paused")

  git(dir, "merge --abort")
  await act(async () => h.mockInput.typeText("r"))
  expect(await h.frame()).not.toContain("merge paused")
})
