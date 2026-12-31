import { appendFile, mkdtemp, truncate, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import {
  type SearchableTask,
  matchMessages,
  prefilterTokens,
  searchTasks,
} from "@sma1lboy/rove-core/engine/history/session-search.ts"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import { describe, expect, it, vi } from "vitest"

const fake = vi.hoisted(() => ({
  sessions: new Map<string, readonly unknown[]>(),
  tabs: new Map<string, string[]>(),
  files: new Map<string, string>(),
  bytes: 0,
  wholeReads: 0,
  looking: 0,
  mostAtOnce: 0,
}))

vi.mock("@sma1lboy/rove-core/tabs/tab-snapshot.ts", () => ({
  readTabsSnapshot: (taskId: string) => ({
    tabs: (fake.tabs.get(taskId) ?? []).map((sessionId) => ({ id: `tab-${sessionId}`, kind: "engine", sessionId })),
  }),
}))
vi.mock("@sma1lboy/rove-core/engine/core/engine-presets.ts", () => ({
  sessionProtocol: (v: string) => v,
}))
vi.mock("@sma1lboy/rove-core/engine/core/registry.ts", async () => {
  const { claudeFold } = await import("@sma1lboy/rove-core/engine/adapters/claude-code-local/history-parse.ts")
  const { fullHistory, readJsonlWindow } = await import("@sma1lboy/rove-core/engine/history/history-window.ts")
  return {
    supportsStructuredHistory: () => true,
    protocolEntry: (vendor: string) => ({
      history: {
        ...(vendor === "matched"
          ? { matchSession: async (_dir: string, o: { prompt?: string }) => o.prompt ?? null }
          : {}),
        listSessionIdsForWorktree: async () => [],
        readHistory: async (id: string) => {
          fake.wholeReads++
          return fake.sessions.get(id) ?? []
        },
        readHistoryWindow: async (id: string, range: never) => {
          const file = fake.files.get(id)
          if (!file) return fullHistory((fake.sessions.get(id) ?? []) as never, range)
          const window = await readJsonlWindow(file, claudeFold(id), range)
          fake.bytes += window.bytesRead ?? 0
          return window
        },
        transcriptPath: async (id: string) => {
          fake.mostAtOnce = Math.max(fake.mostAtOnce, ++fake.looking)
          await new Promise((done) => setImmediate(done))
          fake.looking--
          return fake.files.get(id) ?? null
        },
        latestTranscriptMtimeForWorktree: async () => 0,
      },
    }),
  }
})

const msg = (role: Message["role"], blocks: Message["blocks"], at = "2026-11-01T00:00:00Z"): Message => ({
  role,
  blocks,
  timestamp: at,
  sessionId: "s1",
})

describe("search matching", () => {
  it("neither finds a bot's reaction line nor counts a reply that is only one", () => {
    const messages: Message[] = [
      msg("assistant", [{ type: "text", text: '[react 😂 "final_v2"]' }]),
      msg("assistant", [{ type: "text", text: "[react 👀]\n[quiet]" }]),
      msg("assistant", [{ type: "text", text: "[react 🎉]\nfinal build is up" }]),
    ]
    expect(matchMessages(messages, "final", 5).map((hit) => hit.snippet)).toEqual(["final build is up"])
    expect(matchMessages(messages, "react", 5)).toEqual([])
  })

  it("finds prose in user and assistant turns only, case-insensitively, never tool traffic", () => {
    const messages: Message[] = [
      msg("user", [{ type: "text", text: "Please fix the Rotate-Token banner" }]),
      msg("assistant", [{ type: "tool_call", callId: "c", name: "Bash", input: { command: "grep rotate-token" } }]),
      msg("user", [{ type: "tool_result", callId: "c", output: "rotate-token found", isError: false }]),
      msg("system", [{ type: "text", text: "rotate-token" }]),
      msg("assistant", [{ type: "text", text: "Done: rotate-token now revokes devices." }], "2026-11-01T00:01:00Z"),
    ]
    expect(matchMessages(messages, "rotate-token", 10)).toMatchObject([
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
    expect(prefilterTokens('the "quoted" thing')[0]).toBe("quoted")
    expect(prefilterTokens("C:\\Users\\rove")[0]).toBe("users")
    expect(prefilterTokens("推送通知")[0]).toBe("推送通知")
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
    fake.sessions.set("b", said("deploy the relay again"))
    fake.sessions.set("c", said("deploy the relay twice"))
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

  it("looks for the files of hundreds of conversations a few at a time, newest and earlier ones alike", async () => {
    fake.tabs.set("t4", ["now"])
    fake.sessions.set("now", said("the relay is up"))
    fake.mostAtOnce = 0
    const links = Array.from({ length: 300 }, (_, i) => ({ taskId: "t4", sessionId: `old-${i}` }))
    const result = await searchTasks([task("t4")], "relay", 5, { links })
    expect(result.matches.map((m) => m.taskId)).toEqual(["t4"])
    expect(fake.mostAtOnce).toBeLessThanOrEqual(64)
  })

  it("loads the prompt a task list leaves out before matching a session by it", async () => {
    fake.sessions.set("first message", said("rename the bridge"))
    const lean = { ...task("t3"), vendor: "matched", loadPrompt: async () => "first message" } as SearchableTask
    expect((await searchTasks([lean], "bridge", 5)).matches.map((m) => m.taskId)).toEqual(["t3"])
  })
})

describe("searchTasks over a transcript file", () => {
  const task: SearchableTask = { id: "big", title: "big", repo: "/r", worktreePath: "/w/big", vendor: "claude" }
  const said = (n: number, text: string) =>
    JSON.stringify({ timestamp: `2026-11-01T00:00:0${n % 10}Z`, message: { role: "user", content: text } })

  it("reads the newest matching turns from the end of a large transcript without loading it", async () => {
    const file = path.join(await mkdtemp(path.join(tmpdir(), "rove-search-")), "big.jsonl")
    await writeFile(file, `${said(0, "first relay note")}\n`)
    await truncate(file, 90 * 1024 * 1024)
    await appendFile(
      file,
      `\n${[1, 2, 3, 4].map((n) => said(n, `relay note ${n}`)).join("\n")}\n${said(5, "unrelated")}\n`,
    )
    fake.tabs.set("big", ["s-big"])
    fake.files.set("s-big", file)
    fake.bytes = 0
    fake.wholeReads = 0
    const result = await searchTasks([task], "relay", 10)
    expect(result.matches.map((m) => m.snippet)).toEqual(["relay note 4", "relay note 3", "relay note 2"])
    expect(result.truncated).toBe(false)
    expect(fake.wholeReads).toBe(0)
    expect(fake.bytes).toBeLessThan(1024 * 1024)
  })

  it("stops at the per-session byte cap and says the result is partial", async () => {
    const file = path.join(await mkdtemp(path.join(tmpdir(), "rove-search-")), "capped.jsonl")
    const filler = Array.from({ length: 4000 }, (_, n) => said(n, `filler ${"x".repeat(500)}`)).join("\n")
    await writeFile(file, `${said(0, "ancient relay")}\n${filler}\n`)
    fake.tabs.set("big", ["s-cap"])
    fake.files.set("s-cap", file)
    fake.bytes = 0
    const capped = await searchTasks([task], "ancient", 10, { scanBytes: 256 * 1024 })
    expect(capped.matches).toEqual([])
    expect(capped.truncated).toBe(true)
    expect(fake.bytes).toBeLessThan(1024 * 1024)
    const whole = await searchTasks([task], "ancient", 10)
    expect(whole.matches.map((m) => m.snippet)).toEqual(["ancient relay"])
    expect(whole.truncated).toBe(false)
  })

  it("finds the same whatever the person's own ripgrep settings say", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "rove-search-"))
    const file = path.join(dir, "plain.jsonl")
    await writeFile(file, `${said(1, "rotate the relay token")}\n`)
    fake.tabs.set("big", ["s-config"])
    fake.files.set("s-config", file)
    vi.stubEnv("RIPGREP_CONFIG_PATH", path.join(dir, "ripgreprc"))
    try {
      for (const setting of ["--color=always", "--null", "--glob=!*.jsonl"]) {
        await writeFile(path.join(dir, "ripgreprc"), `${setting}\n`)
        const { matches } = await searchTasks([task], "relay", 10)
        expect(matches.map((m) => m.snippet)).toEqual(["rotate the relay token"])
      }
    } finally {
      vi.unstubAllEnvs()
    }
  })
})
