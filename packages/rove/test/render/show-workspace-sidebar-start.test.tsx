/** @jsxImportSource @opentui/react */
import { afterEach, describe, expect, it, spyOn } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import * as engines from "@sma1lboy/rove-core/engine/routing/account-detect.ts"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { ChildSpawnRequest } from "../../src/tui-react/workspace/handoff/quick-fork"
import { ShowWorkspace } from "../../src/tui-react/workspace/show-workspace"
import * as terminalTabs from "../../src/tui-react/workspace/tabs/TerminalTabs"
import { requestNewTab, reviveEmptiedTabs, takeNewTab } from "../../src/tui-react/workspace/tabs/terminal-tabs-shared"
import { defaultShell } from "../../src/tui/panes/terminal/pty-types"
import { act, renderComponent, waitForFrameText } from "./harness"

const checkout = mkdtempSync(join(tmpdir(), "rove-sidebar-start-"))
const restore: (() => void)[] = []
afterEach(() => {
  for (const reset of restore.splice(0)) reset()
})

type Timing = "before mount" | "while mounted"

async function startFromSidebar(action: "shell" | "continue", timing: Timing) {
  const id = toTaskId(`sidebar-start-${action}-${timing}`)
  const task: Task = {
    id,
    kind: "dir",
    title: "Checkout",
    repo: checkout,
    worktreePath: checkout,
    branch: "",
    status: "in_progress",
    vendor: "claude",
    createdAt: "2026-10-20T00:00:00Z",
    updatedAt: "2026-10-20T00:00:00Z",
  }
  const available = spyOn(engines, "availableEngineIds").mockResolvedValue(["claude", "codex"])
  const host = spyOn(terminalTabs, "TerminalTabs").mockImplementation(() => <text>Tabs mounted</text>)
  restore.push(
    () => available.mockRestore(),
    () => host.mockRestore(),
  )
  const spawned: ChildSpawnRequest[] = []
  const newTasks: number[] = []
  const start = () => {
    reviveEmptiedTabs(null, id, defaultShell())
    requestNewTab(id, action)
  }
  if (timing === "before mount") start()
  const view = await renderComponent(
    <ShowWorkspace
      task={task}
      worktree={task.worktreePath}
      orchestrator={new RemoteOrchestrator(new RoveDaemonClient("/unused-sidebar-start.sock"))}
      focused={true}
      onRequestFocus={() => {}}
      onEditorTabReady={() => {}}
      onEngineSendReady={() => {}}
      onEnginePasteReady={() => {}}
      onDiffTabReady={() => {}}
      onSpawnChild={(request) => spawned.push(request)}
      onQuickFork={() => {}}
      onNewTask={() => newTasks.push(1)}
    />,
    { providers: { dialog: true } },
  )
  if (timing === "while mounted") {
    expect(await view.frame()).toContain("No sessions here")
    await act(async () => start())
  }
  return { id, view, spawned, newTasks }
}

const TIMINGS: Timing[] = ["before mount", "while mounted"]

describe("ctrl+t opens the New session page", () => {
  it("ctrl+t and the sidebar's continue land on it, no picker; ctrl+e is unbound", async () => {
    const { id, view, newTasks } = await startFromSidebar("continue", "before mount")
    await waitForFrameText(view.frame, "No sessions here", { timeoutMs: 1000 })
    await act(async () => view.mockInput.pressKey("t", { ctrl: true }))
    await act(async () => view.mockInput.pressKey("e", { ctrl: true }))
    expect(newTasks).toHaveLength(2)
    expect(takeNewTab(id)).toBeNull()
  })
})

describe("dir sidebar New shell", () => {
  it.each(TIMINGS)("consumes an explicit start %s", async (timing) => {
    const { id, view, spawned } = await startFromSidebar("shell", timing)
    await waitForFrameText(view.frame, "No sessions here", { timeoutMs: 1000 })
    expect(spawned).toHaveLength(1)
    expect(spawned[0]).toMatchObject({ parentTaskId: id, title: "shell" })
    expect(spawned[0]?.tabs?.tabs).toMatchObject([{ kind: "command", id: "tab-1", command: [defaultShell()] }])
    expect(takeNewTab(id)).toBeNull()
  })
})
