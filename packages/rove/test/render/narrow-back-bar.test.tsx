/** @jsxImportSource @opentui/react */

import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { WorkspaceRoot } from "../../src/tui-react/workspace/host"
import { setUiEventReporter } from "../../src/tui-react/workspace/tabs/terminal-tabs-shared"
import { act, renderComponent, waitForFrameText } from "./harness"

let previousHome: string | undefined
beforeAll(() => {
  previousHome = process.env.ROVE_HOME_DIR
  const home = mkdtempSync(join(tmpdir(), "rove-narrow-back-"))
  process.env.ROVE_HOME_DIR = home
  mkdirSync(join(home, ".config", "rove"), { recursive: true })
  writeFileSync(join(home, ".config", "rove", "state.json"), JSON.stringify({ "sidebar.rowStyle": "twoLine" }))
})
afterAll(() => {
  if (previousHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = previousHome
})
afterEach(() => {
  setUiEventReporter(null)
})

const NULL_CELL = createStateCell(null)
const EMPTY_MAP = createStateCell(new Map())
const EMPTY_ARR = createStateCell(Object.freeze([]))
const TASK = Object.freeze({ id: "t1", title: "Phone task", branch: "rove/t1", vendor: "claude", repo: "/repo/x" })
const TASKS = createStateCell(Object.freeze([TASK]))
const ACTIVE = createStateCell("t1")

function fakeOrchestrator(): RemoteOrchestrator {
  return {
    connectionStateSignal: () => createStateCell("online"),
    staleInstallSignal: () => NULL_CELL,
    unresponsiveDaemonSignal: () => NULL_CELL,
    daemonStaleSignal: () => createStateCell(false),
    daemonVersionSignal: () => NULL_CELL,
    daemonRestartingSignal: () => createStateCell(false),
    tasksSignal: () => TASKS,
    activeTaskSignal: () => ACTIVE,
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
    listTasks: () => [TASK],
  } as unknown as RemoteOrchestrator
}

test("a narrow workspace shows a back row whose click returns to the task list", async () => {
  const { frame, mockMouse } = await renderComponent(<WorkspaceRoot orchestrator={fakeOrchestrator()} />, {
    width: 46,
    height: 30,
    providers: { kv: "answered", focus: true, dialog: true, notifications: true },
  })
  await waitForFrameText(frame, "Select a session with a worktree")
  await act(async () => {
    await mockMouse.click(23, 15)
  })
  const workspace = await waitForFrameText(frame, "‹ Sessions")
  expect(workspace).toContain("‹ Sessions")
  expect(workspace).not.toContain("New session")

  const lines = workspace.split("\n")
  const row = lines.findIndex((line) => line.includes("‹ Sessions"))
  await act(async () => {
    await mockMouse.click(lines[row]?.indexOf("‹ Sessions") ?? 0, row)
  })
  const list = await waitForFrameText(frame, "New session")
  expect(list).toContain("New session")
  expect(list).toContain("Phone task")
  expect(list).not.toContain("‹ Sessions")
})
