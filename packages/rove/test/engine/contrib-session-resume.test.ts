import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  antigravityHistoryReader,
  antigravityMetadataPath,
  antigravityTranscriptPath,
  parseAntigravityTranscript,
} from "@sma1lboy/rove-core/engine/adapters/antigravity-local/history.ts"
import { cursorChatsDir, cursorHistoryReader } from "@sma1lboy/rove-core/engine/adapters/cursor-local/history.ts"
import { engineResumeArgv } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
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

  it("matches many Antigravity tasks after reading each file once", async () => {
    const at = "2026-12-06T23:30:00Z"
    const said = (content: string) => JSON.stringify({ type: "USER_INPUT", created_at: at, content })
    const files = new Map([
      [antigravityMetadataPath(), METADATA],
      [antigravityTranscriptPath("newer"), said("fix the login")],
      [antigravityTranscriptPath("elsewhere"), said("write the docs")],
    ])
    const reads: string[] = []
    const reader = antigravityHistoryReader(async (file) => {
      reads.push(file)
      return files.get(file) ?? ""
    })
    const match = reader.sessionMatcher?.()
    const ask = (dir: string, prompt: string) => match?.(dir, { prompt, createdAt: at })
    expect(await ask("/wt", "fix the login")).toBe("newer")
    expect(await ask("/wt", "something else")).toBeNull()
    expect(await ask("/other", "write the docs")).toBe("elsewhere")
    expect([...reads].sort()).toEqual([...files.keys()].sort())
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

  it("reads an Antigravity conversation's turns from its transcript", () => {
    const steps = [
      {
        type: "USER_INPUT",
        created_at: "t0",
        content: "<USER_REQUEST>\nhi\n</USER_REQUEST>\n<ADDITIONAL_METADATA>x</ADDITIONAL_METADATA>",
      },
      { type: "PLANNER_RESPONSE", created_at: "t1", tool_calls: [{ name: "read_file", args: { Path: "a" } }] },
      { type: "GENERIC", created_at: "t2", content: "file body" },
      { type: "PLANNER_RESPONSE", created_at: "t3", content: "hello" },
    ]
    const turns = parseAntigravityTranscript(steps.map((s) => JSON.stringify(s)).join("\n"), "C")
    expect(turns.map((m) => [m.role, m.blocks.map((b) => b.type)])).toEqual([
      ["user", ["text"]],
      ["assistant", ["tool_call"]],
      ["user", ["tool_result"]],
      ["assistant", ["text"]],
    ])
    expect(turns[0]?.blocks[0]).toEqual({ type: "text", text: "hi" })
  })
})
