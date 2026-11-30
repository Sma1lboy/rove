/** @jsxImportSource @opentui/react */
/** Files `t`: the Changes tab switches between the flat path list and a folder tree. */

import { expect, test } from "bun:test"
import { execSync } from "node:child_process"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { FileTree } from "../../src/tui-react/panes/filetree/FileTree"
import { act, renderComponent, waitForFrameText } from "./harness"

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), "rove-changes-tree-"))
  execSync("git init -q -b main", { cwd: dir })
  mkdirSync(join(dir, "src", "core"), { recursive: true })
  writeFileSync(join(dir, "src", "core", "engine.ts"), "one\n")
  writeFileSync(join(dir, "readme.md"), "hello\n")
  execSync("git add -A && git -c user.email=t@t -c user.name=t commit -q -m init", { cwd: dir })
  writeFileSync(join(dir, "src", "core", "engine.ts"), "two\n")
  writeFileSync(join(dir, "readme.md"), "hello again\n")
  return dir
}

test("t groups Changes under folders, a folder folds, and t again returns to the flat list", async () => {
  const h = await renderComponent(
    <FileTree worktreePath={repo()} onOpenFile={() => {}} focused={true} paneWidth={48} />,
    {
      width: 48,
      height: 20,
    },
  )
  await act(async () => h.mockInput.typeText("]"))
  const flat = await waitForFrameText(h.frame, "src/core/engine.ts")
  expect(flat).toContain("[t] tree view")

  await act(async () => h.mockInput.typeText("t"))
  const tree = await waitForFrameText(h.frame, "▾ src/core/")
  expect(tree).toContain("[t] list view")
  expect(tree).toContain("engine.ts")
  expect(tree).not.toContain("src/core/engine.ts")

  // Folders sort first, so the cursor reaches the folder row from the top.
  await act(async () => h.mockInput.typeText("kk"))
  await act(async () => h.mockInput.typeText("h"))
  const folded = await waitForFrameText(h.frame, "▸ src/core/")
  expect(folded).not.toContain("engine.ts")
  expect(folded).toContain("readme.md")

  await act(async () => h.mockInput.typeText("t"))
  const back = await waitForFrameText(h.frame, "src/core/engine.ts")
  expect(back).toContain("[t] tree view")
})
