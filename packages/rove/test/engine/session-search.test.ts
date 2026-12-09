import {
  type SearchableTask,
  matchMessages,
  prefilterToken,
  searchTasks,
} from "@sma1lboy/rove-core/engine/session-search.ts"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import { describe, expect, it, vi } from "vitest"

const fake = vi.hoisted(() => ({ sessions: new Map<string, readonly unknown[]>(), tabs: new Map<string, string[]>() }))

vi.mock("@sma1lboy/rove-core/tabs/tab-snapshot.ts", () => ({
  readTabsSnapshot: (taskId: string) => ({
    tabs: (fake.tabs.get(taskId) ?? []).map((sessionId) => ({ id: `tab-${sessionId}`, kind: "engine", sessionId })),
  }),
}))
vi.mock("@sma1lboy/rove-core/engine/engine-presets.ts", () => ({
  sessionProtocol: (v: string) => v,
}))
vi.mock("@sma1lboy/rove-core/engine/registry.ts", () => ({
  supportsStructuredHistory: () => true,
  protocolEntry: () => ({
    history: {
      listSessionIdsForWorktree: async () => [],
      readHistory: async (id: string) => fake.sessions.get(id) ?? [],
      transcriptPath: async () => null,
      latestTranscriptMtimeForWorktree: async () => 0,
    },
  }),
}))

const msg = (role: Message["role"], blocks: Message["blocks"], at = "2026-11-01T00:00:00Z"): Message => ({
  role,
  blocks,
  timestamp: at,
  sessionId: "s1",
})

describe("search matching", () => {
  it("finds prose in user and assistant turns only, case-insensitively, never tool traffic", () => {
    const messages: Message[] = [
      msg("user", [{ type: "text", text: "Please fix the Rotate-Token banner" }]),
      msg("assistant", [{ type: "tool_call", callId: "c", name: "Bash", input: { command: "grep rotate-token" } }]),
      msg("user", [{ type: "tool_result", callId: "c", output: "rotate-token found", isError: false }]),
      msg("system", [{ type: "text", text: "rotate-token" }]),
      msg("assistant", [{ type: "text", text: "Done: rotate-token now revokes devices." }], "2026-11-01T00:01:00Z"),
    ]
    expect(matchMessages(messages, "rotate-token", 10)).toEqual([
      { role: "user", at: "2026-11-01T00:00:00Z", snippet: "Please fix the Rotate-Token banner" },
      { role: "assistant", at: "2026-11-01T00:01:00Z", snippet: "Done: rotate-token now revokes devices." },
    ])
  })

  it("skips a bot's wake and check-in prompts and its [quiet] replies", () => {
    const messages: Message[] = [
      msg("user", [{ type: "text", text: "[check-in] Nobody wrote this. The owner just renamed you: Scout" }]),
      msg("assistant", [{ type: "text", text: "[quiet]" }]),
      msg("user", [{ type: "text", text: "[wake] hello Scout" }]),
      msg("user", [{ type: "text", text: "Scout, what is new?" }]),
    ]
    expect(matchMessages(messages, "scout", 10).map((h) => h.snippet)).toEqual(["Scout, what is new?"])
  })

  it("stops at the cap and trims a long turn to the text around the hit", () => {
    const long = `${"a ".repeat(200)}needle${" b".repeat(200)}`
    const hits = matchMessages(
      [msg("user", [{ type: "text", text: long }]), msg("user", [{ type: "text", text: "needle" }])],
      "needle",
      1,
    )
    expect(hits).toHaveLength(1)
    expect(hits[0]?.snippet.startsWith("…")).toBe(true)
    expect(hits[0]?.snippet.endsWith("…")).toBe(true)
    expect(hits[0]?.snippet.length).toBeLessThan(140)
  })

  it("prefilters on the longest piece a JSONL file stores verbatim", () => {
    expect(prefilterToken('the "quoted" thing')).toBe("quoted")
    expect(prefilterToken("C:\\Users\\rove")).toBe("Users")
    expect(prefilterToken("推送通知")).toBe("推送通知")
  })
})

describe("searchTasks", () => {
  const task = (id: string): SearchableTask => ({
    id,
    title: id,
    repo: "/r",
    worktreePath: `/w/${id}`,
    vendor: "claude",
  })
  const said = (text: string): readonly Message[] => [msg("user", [{ type: "text", text }])]

  it("reports a partial page when the limit stops the scan inside its last batch", async () => {
    fake.tabs.set("t1", ["a", "b", "c"])
    fake.sessions.set("a", said("deploy the relay"))
    fake.sessions.set("b", said("deploy the relay"))
    fake.sessions.set("c", said("deploy the relay"))
    const result = await searchTasks([task("t1")], "relay", 2)
    expect(result.matches).toHaveLength(2)
    expect(result.truncated).toBe(true)
  })

  it("matches a query typed with extra spaces against prose that wraps across lines", async () => {
    fake.tabs.set("t2", ["d"])
    fake.sessions.set("d", said("rotate the\n  signing key today"))
    const result = await searchTasks([task("t2")], "the   signing", 5)
    expect(result.matches.map((m) => m.snippet)).toEqual(["rotate the signing key today"])
    expect(result.truncated).toBe(false)
  })
})
