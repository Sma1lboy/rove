/** @jsxImportSource @opentui/react */

import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { RemoteOrchestrator, TaskEngineState } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/external-store.ts"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { WorkspaceRoot } from "../../src/tui-react/workspace/host"
import { setUiEventReporter } from "../../src/tui-react/workspace/terminal-tabs-shared"
import { act, renderComponent, waitForFrameText } from "./harness"

let previousHome: string | undefined

beforeAll(() => {
  previousHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-tab-attention-"))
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
  const rollup = createStateCell<ReadonlyMap<string, TaskEngineState>>(new Map([["beta", { state: "running", at: 1 }]]))
  const tabs = createStateCell<ReadonlyMap<string, ReadonlyMap<string, TaskEngineState>>>(new Map())
  const orchestrator = {
    tasksSignal: () => tasks,
    listTasks: () => tasks(),
    activeTaskSignal: () => createStateCell<string | null>(HELD.id),
    setActiveTask: async () => {},
    connectionStateSignal: () => createStateCell("online"),
    staleInstallSignal: () => NULL_CELL,
    daemonStaleSignal: () => createStateCell(false),
    daemonVersionSignal: () => NULL_CELL,
    daemonRestartingSignal: () => FALSE_CELL,
    engineStateSignal: () => rollup,
    engineLifecycleSignal: () => EMPTY_MAP,
    engineTabStatesSignal: () => tabs,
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
  return { orchestrator, tabs }
}

const tabMap = (state: TaskEngineState["state"], at: number) => new Map([["beta", new Map([["tab-1", { state, at }]])]])

test("a tab's turn ending on an unselected task still toasts after an idle tombstone", async () => {
  const { orchestrator, tabs } = fakeOrchestrator([HELD, task("beta")])
  const { frame } = await renderComponent(<WorkspaceRoot orchestrator={orchestrator} />, {
    width: 80,
    height: 24,
    providers: { kv: true, focus: true, dialog: true, notifications: true },
  })
  await act(async () => {
    tabs.set(tabMap("idle", 2))
  })
  await act(async () => {
    tabs.set(tabMap("running", 3))
  })
  expect(await frame()).not.toContain("✓ beta")
  await act(async () => {
    tabs.set(tabMap("turn_complete", 4))
  })
  await waitForFrameText(frame, "✓ beta")
})
