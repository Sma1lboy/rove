/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { execSync } from "node:child_process"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { CapturedFrame } from "@opentui/core"
import { FocusProvider } from "../../src/tui-react/context/focus"
import { HostFilesPane } from "../../src/tui-react/workspace/panes/host-files-pane"
import { renderComponent, waitForFrameText } from "./harness"

const NOOP = (): void => {}

function repoWithFile(): string {
  const repo = mkdtempSync(join(tmpdir(), "rove-files-pane-"))
  execSync("git init -q -b main && git -c user.email=t@t -c user.name=t commit -q --allow-empty -m init", {
    cwd: repo,
  })
  writeFileSync(join(repo, "alpha.ts"), "export {}\n")
  execSync("git add . && git -c user.email=t@t -c user.name=t commit -q -m files", { cwd: repo })
  return repo
}

function mounted(worktree: string, initial: "workspace" | "files") {
  return (
    <FocusProvider initial={initial}>
      <HostFilesPane
        sidebarWidth={24}
        worktree={worktree}
        prBaseRef={undefined}
        focused={false}
        actions={{ onOpenFile: NOOP, onOpenDiff: NOOP, onMention: NOOP }}
      />
    </FocusProvider>
  )
}

function borderColors(frame: CapturedFrame): Set<string> {
  const colors = new Set<string>()
  for (const line of frame.lines) {
    for (const span of line.spans) {
      if (/[╭╮╯╰]/.test(span.text)) colors.add(String(span.fg))
    }
  }
  return colors
}

async function borderColorsWhenFocused(initial: "workspace" | "files"): Promise<Set<string>> {
  const { frame, spans } = await renderComponent(mounted(repoWithFile(), initial), {
    width: 90,
    height: 20,
  })
  await waitForFrameText(frame, "alpha.ts")
  return borderColors(await spans())
}

test("the pane draws a rounded border around the live tree, colored by pane focus", async () => {
  const unfocused = await borderColorsWhenFocused("workspace")
  const focused = await borderColorsWhenFocused("files")
  expect(unfocused.size).toBeGreaterThan(0)
  expect(focused.size).toBe(1)
  expect(unfocused.size).toBe(1)
  expect([...focused][0]).not.toBe([...unfocused][0])
}, 20_000)
