import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import {
  antigravityMetadataPath,
  antigravityTranscriptPath,
} from "@sma1lboy/rove-core/engine/adapters/antigravity-local/history.ts"
import { patchStateFile } from "@sma1lboy/rove-core/state/store.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { createBridgeTranscriptFeed } from "../src/feeds/transcript-feed.ts"
import { readBridgeOutput } from "../src/ops/session/insight.ts"
import { T, fakeApi } from "./task-ops-harness.ts"

const KEYS = ["HOME", "USERPROFILE", "ROVE_HOME_DIR"] as const
const saved = KEYS.map((key) => [key, process.env[key]] as const)
const at = new Date().toISOString()
let home = ""

function write(path: string, value: unknown) {
  expect(path.startsWith(home)).toBe(true)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(value))
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-lean-row-"))
  for (const key of KEYS) process.env[key] = home
  const tab = { kind: "engine", id: "tab-1", ordinal: 1, spawned: true, sessionId: null }
  patchStateFile({ [`terminalTabs.${T}`]: { tabs: [tab], nextOrdinal: 2, activeId: tab.id } })
  const entry = { summary: { WorkspaceURIs: ["file:///repo/shared"], UpdatedAt: at } }
  write(antigravityMetadataPath(), { conversations: { own: entry, other: entry } })
  for (const [id, content] of [
    ["own", "my request"],
    ["other", "unrelated"],
  ] as const)
    write(antigravityTranscriptPath(id), { type: "USER_INPUT", created_at: at, content })
})

afterEach(() => {
  for (const [key, value] of saved) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  rmSync(home, { recursive: true, force: true })
})

test("the chat of a session matched by its first message is found when the cached row has no prompt", async () => {
  const row = {
    id: T,
    title: "t",
    repo: "/repo",
    kind: "task",
    vendor: "antigravity",
    worktreePath: "/repo/shared",
    createdAt: at,
    updatedAt: at,
    hasPrompt: true,
  } as unknown as SerializedTask
  const fake = fakeApi({ "task.get": { task: { ...row, prompt: "my request" } }, "task.list": { tasks: [] } })
  const api = { ...fake.api, localTask: () => row, localTasks: () => [row] }

  expect(await readBridgeOutput(api, { taskId: T, tab: "tab-1", source: "history" })).toMatchObject({
    history: { sessionId: "own" },
  })
  const feed = createBridgeTranscriptFeed({ api, machineOf: () => undefined }) as unknown as {
    deps: { resolveWatchPath(taskId: string, tab?: string): Promise<string | null> }
  }
  expect(await feed.deps.resolveWatchPath(T, "tab-1")).toBe(antigravityTranscriptPath("own"))
})
