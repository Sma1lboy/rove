/** @jsxImportSource @opentui/react */

import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { DaemonConnectionState } from "@sma1lboy/rove-client/client/remote-orchestrator-payloads.ts"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { WorkspaceRoot } from "../../src/tui-react/workspace/host"
import { setUiEventReporter } from "../../src/tui-react/workspace/tabs/terminal-tabs-shared"
import { act, renderComponent, waitForFrameText } from "./harness"

let previousHome: string | undefined

beforeAll(() => {
  previousHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-skew-banner-"))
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

function fakeOrchestrator() {
  const stale = createStateCell(false)
  const daemonVersion = createStateCell<string | null>(null)
  const connection = createStateCell<DaemonConnectionState>("online")
  const staleInstall = createStateCell<string | null>(null)
  const daemonRestarting = createStateCell(false)
  const orchestrator = {
    connectionStateSignal: () => connection,
    staleInstallSignal: () => staleInstall,
    unresponsiveDaemonSignal: () => NULL_CELL,
    daemonStaleSignal: () => stale,
    daemonVersionSignal: () => daemonVersion,
    daemonRestartingSignal: () => daemonRestarting,
    tasksSignal: () => EMPTY_ARR,
    activeTaskSignal: () => NULL_CELL,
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
    listTasks: () => [],
  } as unknown as RemoteOrchestrator
  return { orchestrator, stale, daemonVersion, connection, staleInstall, daemonRestarting }
}

async function mountHost(orchestrator: RemoteOrchestrator) {
  const handle = await renderComponent(<WorkspaceRoot orchestrator={orchestrator} />, {
    width: 80,
    height: 24,
    providers: { kv: "answered", focus: true, dialog: true, notifications: true },
  })
  return handle
}

test("the host mounts the skew banner and drives it from the daemon signal", async () => {
  const { orchestrator, stale, daemonVersion } = fakeOrchestrator()
  const { frame } = await mountHost(orchestrator)
  expect(await frame()).not.toContain("DAEMON OUT OF DATE")

  await act(async () => {
    daemonVersion.set("0.9.1")
    stale.set(true)
  })
  const text = await waitForFrameText(frame, "DAEMON OUT OF DATE")
  expect(text).toContain("v0.9.1")
  expect(text).toContain("refresh Rove")
  expect(text).not.toContain("rove daemon restart")

  await act(async () => {
    stale.set(false)
  })
  expect(await frame()).not.toContain("DAEMON OUT OF DATE")
})

test("a socket disconnect paints no banner of its own", async () => {
  const { orchestrator, stale, daemonVersion, connection } = fakeOrchestrator()
  const { frame } = await mountHost(orchestrator)
  await act(async () => {
    daemonVersion.set("0.9.1")
    stale.set(true)
    connection.set("disconnected")
  })
  const text = await waitForFrameText(frame, "DAEMON OUT OF DATE")
  expect(text).not.toContain("DAEMON DISCONNECTED")
})

test("the host mounts the stale-install banner and drives it from the orchestrator", async () => {
  const { orchestrator, staleInstall } = fakeOrchestrator()
  const { frame } = await mountHost(orchestrator)
  expect(await frame()).not.toContain("ROVE INSTALL IS GONE")

  await act(async () => {
    staleInstall.set("rove: this process is running from an install that no longer exists on disk")
  })
  const text = await waitForFrameText(frame, "ROVE INSTALL IS GONE")
  expect(text.replace(/\s+/g, " ")).toContain("npm install -g @sma1lboy/rove")
})

test("a gone install outranks a stale daemon build — only one banner shows", async () => {
  const { orchestrator, stale, daemonVersion, staleInstall } = fakeOrchestrator()
  const { frame } = await mountHost(orchestrator)
  await act(async () => {
    daemonVersion.set("0.9.1")
    stale.set(true)
    staleInstall.set("rove: this process is running from an install that no longer exists on disk")
  })
  const text = await waitForFrameText(frame, "ROVE INSTALL IS GONE")
  expect(text).not.toContain("DAEMON OUT OF DATE")
})
