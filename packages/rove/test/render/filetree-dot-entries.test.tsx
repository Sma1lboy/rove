/** @jsxImportSource @opentui/react */
/** Files `.`: the All tab hides and shows dot-named files and folders, and says when they are hidden. */

import { expect, test } from "bun:test"
import { execSync } from "node:child_process"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { FileTree } from "../../src/tui-react/panes/filetree/FileTree"
import { act, renderComponent, waitForFrameText } from "./harness"

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), "rove-file-dots-"))
  execSync("git init -q -b main", { cwd: dir })
  mkdirSync(join(dir, ".github"))
  writeFileSync(join(dir, ".github", "ci.yml"), "on: push\n")
  writeFileSync(join(dir, ".prettierrc"), "{}\n")
  writeFileSync(join(dir, "readme.md"), "hello\n")
  execSync("git add -A && git -c user.email=t@t -c user.name=t commit -q -m init", { cwd: dir })
  return dir
}

test(". hides dot files and folders on the All tab, and . again brings them back", async () => {
  const opened: string[] = []
  const h = await renderComponent(
    <FileTree worktreePath={repo()} onOpenFile={(p) => opened.push(p)} focused={true} paneWidth={48} />,
    { width: 48, height: 20 },
  )
  const before = await waitForFrameText(h.frame, ".prettierrc")
  expect(before).toContain(".github")
  expect(before).not.toContain("dot files hidden")

  await act(async () => h.mockInput.typeText("."))
  const hidden = await waitForFrameText(h.frame, "dot files hidden")
  expect(hidden).toContain("readme.md")
  expect(hidden).not.toContain(".prettierrc")
  expect(hidden).not.toContain(".github")
  // The only row left holds the cursor, so enter opens it.
  act(() => h.mockInput.pressEnter())
  expect(opened).toEqual(["readme.md"])

  await act(async () => h.mockInput.typeText("."))
  const shown = await waitForFrameText(h.frame, ".prettierrc")
  expect(shown).toContain(".github")
  expect(shown).not.toContain("dot files hidden")
  // The cursor stays on the file it was on, not the row index it had.
  act(() => h.mockInput.pressEnter())
  expect(opened).toEqual(["readme.md", "readme.md"])
})
