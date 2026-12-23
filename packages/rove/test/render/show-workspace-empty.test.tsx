/** @jsxImportSource @opentui/react */

import { describe, expect, it } from "bun:test"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { ShowWorkspace } from "../../src/tui-react/workspace/show-workspace"
import { resetTabsSyncForTests } from "../../src/tui-react/workspace/tabs/tabs-sync"
import { tabsByTask } from "../../src/tui-react/workspace/tabs/terminal-tabs-shared"
import { act, renderComponent } from "./harness"

const EMPTY = Object.freeze({})
const EMPTY_TAB_STATES: ReadonlyMap<string, never> = Object.freeze(new Map<string, never>())
const NO_TASKS = Object.freeze([]) as readonly Task[]
const ONE_TASK = Object.freeze([{ id: "t1" }]) as unknown as readonly Task[]

const store = <T,>(value: T) => ({ subscribe: () => () => {}, get: () => value })

const orchestratorWith = (tasks: readonly Task[]): RemoteOrchestrator =>
  ({
    transcriptActivityStore: () => store(EMPTY),
    engineTabStatesSignal: () => store(EMPTY_TAB_STATES),
    tasksSignal: () => store(tasks),
  }) as unknown as RemoteOrchestrator

const props = (tasks: readonly Task[]) =>
  ({
    task: undefined,
    worktree: null,
    orchestrator: orchestratorWith(tasks),
    focused: false,
    onRequestFocus: () => {},
    onEditorTabReady: () => {},
    onEngineSendReady: () => {},
    onEnginePasteReady: () => {},
    onDiffTabReady: () => {},
    onSpawnChild: () => {},
    onQuickFork: () => {},
  }) as const

const frameFor = async (tasks: readonly Task[]): Promise<string> => {
  const { frame } = await renderComponent(<ShowWorkspace {...props(tasks)} />, { providers: { dialog: true } })
  await act(async () => {})
  return await frame()
}

describe("ShowWorkspace empty states", () => {
  it("teaches when no task exists at all", async () => {
    expect(await frameFor(NO_TASKS)).toContain("Welcome to Rove")
  })
})

const SELECTED = { id: "t1", repo: "/repos/rove", kind: "task" } as unknown as Task

const frameForTask = async (task: Task): Promise<string> => {
  const { frame } = await renderComponent(<ShowWorkspace {...props(ONE_TASK)} task={task} worktree="/wt/t1" />, {
    providers: { dialog: true },
  })
  await act(async () => {})
  return await frame()
}

describe("a task whose last tab was closed", () => {
  it("renders the no-sessions placeholder instead of mounting tabs", async () => {
    resetTabsSyncForTests()
    tabsByTask.set("t1", { tabs: [], activeId: "tab-1", nextOrdinal: 2 })
    expect(await frameForTask(SELECTED)).toContain("No sessions here")
  })

  it("waits for a choice before a never-opened dir task starts", async () => {
    resetTabsSyncForTests()
    expect(await frameForTask({ ...SELECTED, kind: "dir" })).toContain("No sessions here")
    expect(tabsByTask.has("t1")).toBe(false)
  })

  it("mounts normally when the tabs are merely UNKNOWN", async () => {
    resetTabsSyncForTests()
    expect(await frameForTask(SELECTED)).not.toContain("No sessions here")
  })
})

describe("a task on a remote ssh:// project", () => {
  const REMOTE = { id: "t1", repo: "ssh://me@buildbox", kind: "task" } as unknown as Task

  const frameForRemote = async (task: Task, worktree: string): Promise<string> => {
    resetTabsSyncForTests()
    const { frame } = await renderComponent(<ShowWorkspace {...props(ONE_TASK)} task={task} worktree={worktree} />)
    await act(async () => {})
    return await frame()
  }

  it("says what is unimplemented instead of mounting an engine tab", async () => {
    const frame = await frameForRemote(REMOTE, "/srv/rove/me-buildbox/t1")
    expect(frame).toContain("SSH is not implemented")
    expect(frame).toContain("ssh://me@buildbox")
  })

  it("catches a remote WORKTREE under a repo key that reads local", async () => {
    expect(await frameForRemote(SELECTED, "ssh://me@buildbox/srv/rove/t1")).toContain("SSH is not implemented")
  })
})

describe("a session on another computer", () => {
  it("stops saying it is restoring once that computer's answer is an error", async () => {
    resetTabsSyncForTests()
    const origin = { machineId: "nowhere", hostLabel: "nowhere" }
    const { frame } = await renderComponent(
      <ShowWorkspace {...props(ONE_TASK)} task={{ ...SELECTED, origin } as Task} worktree="/wt/t1" />,
      { providers: { dialog: true } },
    )
    await act(async () => {})
    const shown = await frame()
    expect(shown).toContain('"nowhere"')
    expect(shown).not.toContain("restoring session")
  })
})
