/** @jsxImportSource @opentui/react */

import { describe, expect, it } from "bun:test"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { ShowWorkspace } from "../../src/tui-react/workspace/show-workspace"
import { setTaskTabs, tabsByTask } from "../../src/tui-react/workspace/tabs/terminal-tabs-shared"
import { act, renderComponent } from "./harness"

const EMPTY_MAP = new Map<string, never>()
const ONE_TASK = Object.freeze([{ id: "t1" }]) as unknown as readonly Task[]
const store = <T,>(value: T) => ({ subscribe: () => () => {}, get: () => value })

const orchestrator = () =>
  ({
    transcriptActivityStore: () => store(EMPTY_MAP),
    engineTabStatesSignal: () => store(EMPTY_MAP),
    tasksSignal: () => store(ONE_TASK),
  }) as unknown as RemoteOrchestrator

const SELECTED = { id: "t1", repo: "/repos/rove", kind: "task" } as unknown as Task

const props = () =>
  ({
    task: SELECTED,
    worktree: "/wt/t1",
    orchestrator: orchestrator(),
    focused: false,
    onRequestFocus: () => {},
    onEditorTabReady: () => {},
    onEngineSendReady: () => {},
    onEnginePasteReady: () => {},
    onDiffTabReady: () => {},
    onSpawnChild: () => {},
    onQuickFork: () => {},
  }) as const

describe("the tab map changing under a mounted ShowWorkspace", () => {
  it("re-decides when the task's tabs change after first render", async () => {
    tabsByTask.clear()
    tabsByTask.set("t1", { tabs: [], activeId: "tab-1", nextOrdinal: 2 })

    const { frame } = await renderComponent(<ShowWorkspace {...props()} />, { providers: { dialog: true } })
    await act(async () => {})
    expect(await frame()).toContain("No sessions here")

    await act(async () => {
      setTaskTabs("t1", {
        tabs: [{ kind: "engine", id: "tab-1", title: null, ordinal: 1 }],
        activeId: "tab-1",
        nextOrdinal: 2,
      })
    })

    expect(await frame()).not.toContain("No sessions here")
  })
})
