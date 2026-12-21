/** @jsxImportSource @opentui/react */
import { afterEach, expect, it, spyOn } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { Profiler } from "react"
import { ShowWorkspace } from "../../src/tui-react/workspace/show-workspace"
import * as terminalTabs from "../../src/tui-react/workspace/tabs/TerminalTabs"
import { act, renderComponent, settle, waitForFrameText } from "./harness"

const root = mkdtempSync(join(tmpdir(), "rove-folder-missing-"))
afterEach(() => rmSync(root, { recursive: true, force: true }))

it("a session whose folder is gone shows that instead of spawning, and starts once the folder is back", async () => {
  const worktree = join(root, "gone")
  const task: Task = {
    id: toTaskId("folder-missing"),
    kind: "task",
    title: "Gone",
    repo: root,
    worktreePath: worktree,
    branch: "feat/gone",
    status: "in_progress",
    vendor: "claude",
    createdAt: "2026-12-05T00:00:00Z",
    updatedAt: "2026-12-05T00:00:00Z",
  }
  let mounts = 0
  const host = spyOn(terminalTabs, "TerminalTabs").mockImplementation(() => {
    mounts++
    return <text>Tabs mounted</text>
  })
  let renders = 0
  const noop = () => {}
  const view = await renderComponent(
    <Profiler id="workspace" onRender={() => renders++}>
      <ShowWorkspace
        task={task}
        worktree={worktree}
        orchestrator={new RemoteOrchestrator(new RoveDaemonClient("/unused-folder-missing.sock"))}
        focused={true}
        onRequestFocus={noop}
        onEditorTabReady={noop}
        onEngineSendReady={noop}
        onEnginePasteReady={noop}
        onDiffTabReady={noop}
        onSpawnChild={noop}
        onQuickFork={noop}
      />
    </Profiler>,
    { width: 140, providers: { dialog: true } },
  )
  try {
    const frame = await waitForFrameText(view.frame, "folder doesn't exist")
    expect(frame.replace(/\s/g, "")).toContain(worktree.replace(/\s/g, ""))
    expect(mounts).toBe(0)
    const before = renders
    await settle(1000)
    expect(renders - before).toBe(0)

    mkdirSync(worktree)
    const rows = (await view.frame()).split("\n")
    const y = rows.findIndex((row) => row.includes("[ Check again ]"))
    await act(async () => view.mockMouse.click((rows[y] ?? "").indexOf("[ Check again ]") + 2, y))
    await waitForFrameText(view.frame, "Tabs mounted")
    expect(mounts).toBeGreaterThan(0)
  } finally {
    host.mockRestore()
  }
})
