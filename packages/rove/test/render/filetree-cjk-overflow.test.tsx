/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { execSync } from "node:child_process"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { displayWidth } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import { FileTree } from "../../src/tui-react/panes/filetree/FileTree"
import { act, renderComponent, waitForFrameText } from "./harness"

const PANE_WIDTH = 34

function repoWith(path: string): string {
  const repo = mkdtempSync(join(tmpdir(), "rove-cjk-"))
  execSync("git init -q -b main && git -c user.email=t@t -c user.name=t commit -q --allow-empty -m init", { cwd: repo })
  const file = join(repo, path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, "hello\n")
  execSync("git add -A && git -c user.email=t@t -c user.name=t commit -q -m add", { cwd: repo })
  writeFileSync(file, "hello\nworld\nagain\n")
  return repo
}

async function changesFrame(repo: string, marker: string): Promise<string> {
  const { frame, mockInput } = await renderComponent(
    <FileTree worktreePath={repo} onOpenFile={() => {}} focused={true} paneWidth={PANE_WIDTH} />,
    { width: PANE_WIDTH, height: 20 },
  )
  act(() => mockInput.pressKey("]"))
  return waitForFrameText(frame, marker)
}

function widestLine(text: string): number {
  return Math.max(...text.split("\n").map((line) => displayWidth(line.replace(/\s+$/, ""))))
}

test("a CJK Changes row stays inside the pane's cell width", async () => {
  const path = "文档/设计/终端渲染说明书笔记.md"
  expect([...path].length).toBeLessThan(26)
  expect(displayWidth(path)).toBeGreaterThan(26)

  const text = await changesFrame(repoWith(path), ".md")
  expect(text).toContain(".md")
  expect(text).toContain("笔记.md")
  expect(widestLine(text)).toBeLessThanOrEqual(PANE_WIDTH)
})

test("the All tab shows a CJK filename, not git's octal escaping", async () => {
  const repo = repoWith("文档/设计/终端渲染说明书笔记.md")
  const { frame } = await renderComponent(
    <FileTree worktreePath={repo} onOpenFile={() => {}} focused={true} paneWidth={PANE_WIDTH} />,
    { width: PANE_WIDTH, height: 20 },
  )
  const text = await waitForFrameText(frame, "文档")
  expect(text).not.toContain("\\346")
  expect(widestLine(text)).toBeLessThanOrEqual(PANE_WIDTH)
})
