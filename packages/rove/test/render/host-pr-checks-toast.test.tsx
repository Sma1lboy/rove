/** @jsxImportSource @opentui/react */

import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { type PRCheckState, type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { WorkspaceRoot } from "../../src/tui-react/workspace/host"
import { setUiEventReporter } from "../../src/tui-react/workspace/tabs/terminal-tabs-shared"
import { act, renderComponent, waitForFrameText } from "./harness"

let previousHome: string | undefined

beforeAll(() => {
  previousHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-pr-checks-"))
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

function withChecks(checkState: PRCheckState): Task {
  return task("beta", {
    prStatus: { provider: "github", lifecycle: "open", checkState, number: 7 },
  })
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

function occurrences(text: string, needle: string): number {
  return text.split(needle).length - 1
}

test("checks resolving on an unselected task raise the host's toast — starting is silent", async () => {
  const { orchestrator, tasks } = fakeOrchestrator([HELD, withChecks("none")])
  const { frame } = await renderComponent(<WorkspaceRoot orchestrator={orchestrator} />, {
    width: 80,
    height: 24,
    providers: { kv: "answered", focus: true, dialog: true, notifications: true },
  })
  expect(await frame()).not.toContain("Checks")

  await act(async () => {
    tasks.set([HELD, withChecks("pending")])
  })
  expect(await frame()).not.toContain("Checks")

  await act(async () => {
    tasks.set([HELD, withChecks("failing")])
  })
  const text = await waitForFrameText(frame, 'Checks failed for "beta"')
  expect(text).toContain("#7")

  await act(async () => {
    tasks.set([HELD, withChecks("failing")])
  })
  expect(occurrences(await frame(), "Checks failed")).toBe(1)
})
