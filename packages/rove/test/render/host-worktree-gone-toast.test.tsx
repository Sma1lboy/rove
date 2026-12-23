/** @jsxImportSource @opentui/react */

import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { WorkspaceRoot } from "../../src/tui-react/workspace/host"
import { setUiEventReporter } from "../../src/tui-react/workspace/tabs/terminal-tabs-shared"
import { act, renderComponent, waitForFrameText } from "./harness"

let previousHome: string | undefined

beforeAll(() => {
  previousHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-worktree-gone-"))
})

afterAll(() => {
  if (previousHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = previousHome
})

afterEach(() => {
  setUiEventReporter(null)
})

const NULL_CELL = createStateCell(null)
const FALSE_CELL = createStateCell(false)
const EMPTY_MAP = createStateCell(new Map())
const EMPTY_ARR = createStateCell(Object.freeze([]))

function task(id: string, over: Partial<Task> = {}): Task {
  return {
    id: toTaskId(id),
    title: id,
    repo: "/repos/rove",
    branch: `feat/${id}`,
    worktreePath: `/wt/${id}`,
    kind: "task",
    status: "in_progress",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    ...over,
  }
}

const HELD = task("held", { worktreePath: "" })

function fakeOrchestrator(initial: readonly Task[]) {
  const tasks = createStateCell<readonly Task[]>(initial)
  const orchestrator = {
    tasksSignal: () => tasks,
    listTasks: () => tasks(),
    activeTaskSignal: () => createStateCell<string | null>(HELD.id),
    setActiveTask: async () => {},
    connectionStateSignal: () => createStateCell("online"),
    staleInstallSignal: () => NULL_CELL,
    unresponsiveDaemonSignal: () => NULL_CELL,
    daemonStaleSignal: () => createStateCell(false),
    daemonVersionSignal: () => NULL_CELL,
    daemonRestartingSignal: () => FALSE_CELL,
    engineStateSignal: () => EMPTY_MAP,
    engineLifecycleSignal: () => EMPTY_MAP,
    engineTabStatesSignal: () => EMPTY_MAP,
    attentionInboxSignal: () => EMPTY_ARR,
    taskJobsSignal: () => EMPTY_MAP,
    rowTokensSignal: () => EMPTY_MAP,
    worktreeChangesSignal: () => NULL_CELL,
    transcriptActivitySignal: () => NULL_CELL,
    transcriptActivityStore: () => NULL_CELL,
    usageSnapshotSignal: () => NULL_CELL,
    contextUsageSignal: () => NULL_CELL,
    uiPrefsSignal: () => NULL_CELL,
    keybindingsRevSignal: () => NULL_CELL,
    updateSignal: () => NULL_CELL,
    tabOpenStore: () => NULL_CELL,
    tabCloseStore: () => NULL_CELL,
    tabRenameStore: () => NULL_CELL,
    tabAddStore: () => NULL_CELL,
    uiPromptStore: () => NULL_CELL,
    noticeStore: () => NULL_CELL,
    reportUiEvent: () => {},
    reportEngineInterrupt: () => {},
  } as unknown as RemoteOrchestrator
  return { orchestrator, tasks }
}

test("a worktree vanishing under an unselected task raises the host's toast", async () => {
  const { orchestrator, tasks } = fakeOrchestrator([HELD, task("beta")])
  const { frame } = await renderComponent(<WorkspaceRoot orchestrator={orchestrator} />, {
    width: 80,
    height: 24,
    providers: { kv: "answered", focus: true, dialog: true, notifications: true },
  })
  expect(await frame()).not.toContain("is gone")

  await act(async () => {
    tasks.set([HELD, task("beta", { worktreePath: "" })])
  })
  const text = await waitForFrameText(frame, 'Worktree for "beta" is gone')
  expect(text).toContain("Closed 0 tab")
})

test("a worktree Rove removed itself raises no error, and one removed outside it still does", async () => {
  const { orchestrator, tasks } = fakeOrchestrator([HELD, task("landed"), task("beta")])
  const { frame } = await renderComponent(<WorkspaceRoot orchestrator={orchestrator} />, {
    width: 80,
    height: 24,
    providers: { kv: "answered", focus: true, dialog: true, notifications: true },
  })
  await frame()

  const landed = task("landed", { worktreePath: "", worktreeRemoved: true })
  await act(async () => {
    tasks.set([HELD, landed, task("beta")])
  })
  await act(async () => {
    tasks.set([HELD, landed, task("beta", { worktreePath: "" })])
  })
  const text = await waitForFrameText(frame, 'Worktree for "beta" is gone')
  expect(text).not.toContain('Worktree for "landed" is gone')
})
