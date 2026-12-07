import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  antigravityHistoryReader,
  antigravityMetadataPath,
} from "@sma1lboy/rove-core/engine/antigravity-local/history.ts"
import { cursorChatsDir, cursorHistoryReader } from "@sma1lboy/rove-core/engine/cursor-local/history.ts"
import { engineResumeArgv } from "@sma1lboy/rove-core/engine/engine-presets.ts"
import { describe, expect, it } from "vitest"

const METADATA = JSON.stringify({
  conversations: {
    newer: { summary: { UpdatedAt: "2026-12-06T23:32:43Z", WorkspaceURIs: ["file:///wt"] } },
    older: { summary: { UpdatedAt: "2026-12-01T19:55:14Z", WorkspaceURIs: ["file:///wt"] } },
    elsewhere: { summary: { UpdatedAt: "2026-12-07T01:16:53Z", WorkspaceURIs: ["file:///other"] } },
    internal: { is_internal: true, last_modified_time: "2026-12-04T15:15:30-08:00" },
  },
})

describe("resuming a contrib engine's saved conversation", () => {
  it("lists an Antigravity worktree's conversations oldest first and resumes one by id", async () => {
    const reader = antigravityHistoryReader(async (file) => (file === antigravityMetadataPath() ? METADATA : ""))

    expect(await reader.listSessionIdsForWorktree("/wt")).toEqual(["older", "newer"])
    expect(await reader.latestTranscriptMtimeForWorktree("/wt")).toBe(Date.parse("2026-12-06T23:32:43Z"))
    expect(await antigravityHistoryReader(async () => "{torn").listSessionIdsForWorktree("/wt")).toEqual([])
    expect(engineResumeArgv(["agy", "--model", "m"], "antigravity", "newer")).toEqual([
      "agy",
      "--model",
      "m",
      "--conversation",
      "newer",
    ])
    expect(engineResumeArgv(["agy", "--continue"], "antigravity", "newer")).toBeNull()
  })

  it("lists a Cursor worktree's chats oldest first and resumes one by id", async () => {
    const home = mkdtempSync(join(tmpdir(), "rove-cursor-chats-"))
    const chats = cursorChatsDir("/wt", home)
    for (const [id, at] of [
      ["chat-new", 2000],
      ["chat-old", 1000],
    ] as const) {
      mkdirSync(join(chats, id), { recursive: true })
      writeFileSync(join(chats, id, "store.db"), "")
      utimesSync(join(chats, id, "store.db"), at, at)
    }
    mkdirSync(join(chats, "half-written"))

    expect(await cursorHistoryReader(home).listSessionIdsForWorktree("/wt")).toEqual(["chat-old", "chat-new"])
    expect(await cursorHistoryReader(home).listSessionIdsForWorktree("/unknown")).toEqual([])
    expect(engineResumeArgv(["cursor-agent"], "cursor", "chat-new")).toEqual(["cursor-agent", "--resume", "chat-new"])
  })
})
