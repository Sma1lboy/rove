/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { execSync } from "node:child_process"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { FocusProvider } from "../../src/tui-react/context/focus"
import { HostFilesPane } from "../../src/tui-react/workspace/panes/host-files-pane"
import { act, renderComponent, waitForFrameText } from "./harness"

const NOOP = (): void => {}

function repoWithFile(): string {
  const repo = mkdtempSync(join(tmpdir(), "rove-files-header-"))
  execSync("git init -q -b main && git -c user.email=t@t -c user.name=t commit -q --allow-empty -m init", {
    cwd: repo,
  })
  writeFileSync(join(repo, "alpha.ts"), "export {}\n")
  execSync("git add . && git -c user.email=t@t -c user.name=t commit -q -m files", { cwd: repo })
  return repo
}

async function headerLines(): Promise<string[]> {
  const { frame } = await renderComponent(
    <FocusProvider initial="files">
      <HostFilesPane
        sidebarWidth={24}
        worktree={repoWithFile()}
        prBaseRef={undefined}
        focused={false}
        actions={{ onOpenFile: NOOP, onOpenDiff: NOOP, onMention: NOOP }}
      />
    </FocusProvider>,
    { width: 160, height: 40 },
  )
  return (await waitForFrameText(frame, "alpha.ts")).split("\n")
}

test("the header opens on the All / Changes tabs, with no action chips", async () => {
  const lines = await headerLines()
  expect(lines.findIndex((line) => line.includes("Changes"))).toBe(1)
})

test("Changes offers the whole diff in a repository, and not in a folder outside git", async () => {
  const changesTab = async (noRepo: boolean) => {
    const h = await renderComponent(
      <FocusProvider initial="files">
        <HostFilesPane
          sidebarWidth={24}
          worktree={repoWithFile()}
          prBaseRef={undefined}
          focused={true}
          noRepo={noRepo}
          actions={{ onOpenFile: NOOP, onOpenDiff: NOOP, onMention: NOOP }}
        />
      </FocusProvider>,
      { width: 160, height: 40 },
    )
    await waitForFrameText(h.frame, "alpha.ts")
    await act(async () => h.mockInput.typeText("]"))
    return waitForFrameText(h.frame, "[t] tree view")
  }
  expect(await changesTab(false)).toContain("[D] diff everything")
  expect(await changesTab(true)).not.toContain("[D] diff everything")
})
