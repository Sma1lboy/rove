import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { daemonRuntime } from "@/core/daemon-runtime"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import {
  antigravityMetadataPath,
  antigravityTranscriptPath,
} from "@sma1lboy/rove-core/engine/adapters/antigravity-local/history.ts"
import { planChatContinuation, planWorktreeHandoff } from "@sma1lboy/rove-core/engine/session/session-handoff-plan.ts"
import { patchStateFile } from "@sma1lboy/rove-core/state/store.ts"
import type { DaemonTask } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { launchSessionRecorder } from "@sma1lboy/rove-daemon/daemon/quota/launch-session-recorder.ts"
import { TabsStore } from "@sma1lboy/rove-daemon/daemon/stores/tabs-store.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { SAID, SAID_AT, recordConversation } from "../engine/history-fixtures.ts"
import { FakeClient, expectApiError, recordingDelivery, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

const cwd = "/repo/shared"
const tab = { kind: "engine", id: "tab-1", ordinal: 1, spawned: true, sessionId: null }
const state = { tabs: [tab], nextOrdinal: 2, activeId: tab.id }
const task = taskFixture({
  vendor: "antigravity",
  worktreePath: cwd,
  prompt: "my request",
  createdAt: new Date().toISOString(),
}) as unknown as DaemonTask
function write(path: string, ...lines: unknown[]) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, lines.map((l) => JSON.stringify(l)).join("\n"))
}
function brain(id: string, text: string, at = task.createdAt) {
  write(
    antigravityTranscriptPath(id),
    { type: "USER_INPUT", created_at: at, content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>\n<meta/>` },
    { type: "USER_INPUT", created_at: at, content: "my request" },
    { type: "PLANNER_RESPONSE", content: id },
  )
}
beforeEach(() => {
  const home = mkdtempSync(join(tmpdir(), "rove-task-log-"))
  for (const key of ["HOME", "USERPROFILE", "ROVE_HOME_DIR", "CODEX_HOME"]) vi.stubEnv(key, home)
  patchStateFile({ "terminalTabs.t1": state })
  const entry = (ms: number) => ({
    summary: { WorkspaceURIs: ["file:///repo/shared"], UpdatedAt: new Date(Date.now() + ms).toISOString() },
  })
  write(antigravityMetadataPath(), { conversations: { own: entry(1), other: entry(2) } })
  brain("own", "my request")
  brain("other", "unrelated")
})
afterEach(() => {
  vi.unstubAllEnvs()
})
function fixture() {
  return new FakeClient({
    "task.get": () => ({ task }),
    "task.list": () => ({ tasks: [task, { ...task, id: "sibling" }] }),
    "tabs.get": () => ({ state, rev: 1 }),
    "task.spawn": () => ({
      taskId: "kid",
      task: taskFixture({
        id: "kid",
        vendor: "codex",
        command: "codex",
        parentTaskId: "t1",
        sharesWorkspaceOf: "t1",
        worktreePath: cwd,
      }),
      parentDirty: false,
      sharedLinks: [],
    }),
    "task.setCommand": () => ({}),
    "task.setPrompt": () => ({}),
    "tabs.apply": () => ({ state, rev: 2, opened: [] }),
  })
}
const handoff = ["--parent", "t1", "--no-worktree", "--command", "codex", "--handoff-from", "tab-1"]
it("hands off and reads the original request despite a newer sibling with the same follow-up", async () => {
  const { calls, deliver } = recordingDelivery()
  const opts = { client: fixture(), runtime: stubRuntime({ deliverPrompt: deliver }) }
  await invokeVerb("add", handoff, opts)
  expect(calls[0]?.prompt).toContain(antigravityTranscriptPath("own"))
  const preview = await planWorktreeHandoff(tab, "antigravity", cwd, undefined, true, task)
  expect(preview).toMatchObject({ kind: "handoff", prompt: expect.stringContaining("[assistant] own") })
  expect(JSON.stringify(preview)).not.toContain(antigravityTranscriptPath("own"))
  for (const flags of [[], ["--tab", "tab-1"]]) {
    expect(await invokeVerb("read-output", ["--task-id", "t1", "--source", "history", ...flags], opts)).toMatchObject({
      history: { sessionId: "own" },
    })
  }
})
it("rejects distant and ambiguous first inputs without using the newest conversation", async () => {
  const opts = { client: fixture(), runtime: stubRuntime() }
  brain("own", "my request", "2000-01-01T00:00:00Z")
  await expectApiError(() => invokeVerb("add", handoff, opts), "NO_TRANSCRIPT")
  await expectApiError(
    () => invokeVerb("read-output", ["--task-id", "t1", "--source", "history"], opts),
    "HISTORY_REQUIRED",
  )
  brain("own", "my request")
  brain("other", "my request")
  await expectApiError(() => invokeVerb("add", handoff, opts), "NO_TRANSCRIPT")
  expect(
    await planChatContinuation({ ...tab, sessionId: "own" }, "antigravity", "codex", cwd, undefined, task),
  ).toMatchObject({ kind: "handoff", prompt: expect.stringContaining(antigravityTranscriptPath("own")) })
})
it("records the launch on its engine tab", async () => {
  write(antigravityMetadataPath(), { conversations: { own: { summary: { WorkspaceURIs: null } } } })
  const tabs = new TabsStore(undefined, { publish: vi.fn() })
  tabs.apply(task.id, [{ op: "seed", state }])
  launchSessionRecorder({ getTask: () => task }, daemonRuntime, tabs)(task.id, tab.id, "antigravity")
  await vi.waitFor(() => expect(tabs.get(task.id).state?.tabs[0]).toMatchObject({ sessionId: "own", spawned: true }))
})

function readAfterReplacement() {
  const original = { ...task, vendor: "claude", prompt: SAID, createdAt: SAID_AT }
  const client = new FakeClient({
    "task.get": () => ({ task: original }),
    "task.list": () => ({ tasks: [original] }),
    "agentTurn.list": () => ({ turns: [{ taskId: task.id, vendor: "antigravity", sessionId: "past" }] }),
  })
  return (...flags: string[]) =>
    invokeVerb("read-output", ["--task-id", task.id, "--source", "history", ...flags], {
      client,
      runtime: stubRuntime(),
    })
}

it("reads the replacement engine's first turn without a tab and keeps that cursor on the same conversation", async () => {
  const home = process.env.HOME!
  vi.stubEnv("CODEX_HOME", join(home, ".codex"))
  const id = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
  recordConversation.codex(home, cwd, id)
  const read = readAfterReplacement()
  patchStateFile({ "terminalTabs.t1": { ...state, tabs: [{ ...tab, vendor: "codex" }] } })
  const expected = {
    source: "history",
    history: { sessionId: id, messages: [{ role: "user", blocks: [{ text: SAID }] }] },
  }
  expect(await read("--tab", tab.id)).toMatchObject(expected)
  const page = (await read()) as { cursor: string }
  expect(page).toMatchObject(expected)
  expect(await read("--cursor", page.cursor)).toMatchObject({ history: { sessionId: id, messages: [] } })
  await expectApiError(() => read("--cursor", page.cursor, "--tab", tab.id), "CURSOR_INVALID")
  recordConversation.codex(home, cwd, "bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee")
  await expectApiError(() => read(), "HISTORY_REQUIRED")
})

it("follows the canonical replacement's pin without reading a view, a sibling tab or the newest session", async () => {
  const read = readAfterReplacement()
  const tabs = [
    { ...tab, ptyTask: { id: "child" } },
    { ...tab, id: "tab-3", ordinal: 3, vendor: "antigravity", sessionId: "own" },
    { ...tab, id: "tab-4", ordinal: 4, vendor: "antigravity", sessionId: "other" },
  ]
  patchStateFile({ "terminalTabs.t1": { tabs, activeId: "tab-4", nextOrdinal: 5 } })
  expect(await read("--tab", "tab-4")).toMatchObject({ history: { sessionId: "other" } })
  expect(await read()).toMatchObject({ history: { sessionId: "own" } })
  brain("past", "earlier")
  expect(await read("--session", "past")).toMatchObject({ history: { sessionId: "past" } })
  await expectApiError(() => read("--session", "unrelated"), "HISTORY_REQUIRED")
})

it("forks the matching rollout when two share the directory", async () => {
  const ids = ["aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", "bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee"]
  ids.forEach((id, i) =>
    write(
      join(process.env.CODEX_HOME!, "sessions/2026/12/11", `rollout-2026-12-11T00-00-0${i}-${id}.jsonl`),
      { type: "session_meta", payload: { cwd, id } },
      {
        type: "response_item",
        timestamp: task.createdAt,
        payload: { type: "message", role: "user", content: [{ type: "input_text", text: i ? "other" : task.prompt }] },
      },
    ),
  )
  expect(await planChatContinuation(tab, "codex", "codex", cwd, undefined, task)).toEqual({
    kind: "fork",
    sessionId: ids[0],
  })
})
