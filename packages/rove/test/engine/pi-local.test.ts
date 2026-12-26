import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { stubUserHome } from "../user-home.ts"

const tmpHome = vi.hoisted(() => {
  const { mkdtempSync: mk } = require("node:fs")
  const { tmpdir: td } = require("node:os")
  const { join: j } = require("node:path")
  return mk(j(td(), "rove-pi-home-"))
})

beforeEach(() => stubUserHome(tmpHome))

vi.mock("node:os", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:os")>()
  return { ...actual, homedir: () => tmpHome, default: { ...actual, homedir: () => tmpHome } }
})

afterAll(() => {
  rmSync(tmpHome, { recursive: true, force: true })
})
import { parsePiSessionJsonl, parsePiSessionRaw } from "@sma1lboy/rove-core/engine/adapters/pi-local/history-parse.ts"
import {
  type PiHistoryDeps,
  latestTranscriptMtimeForWorktree,
  listSessionIdsForWorktree,
  readHistory,
  sessionDirNamesForWorktree,
  sessionIdFromFileName,
  transcriptPath,
} from "@sma1lboy/rove-core/engine/adapters/pi-local/history.ts"
import { OMP_SCREEN_MANIFEST, PI_SCREEN_MANIFEST } from "@sma1lboy/rove-core/engine/adapters/pi-local/screen.ts"
import { sniffProtocolFromTitle } from "@sma1lboy/rove-core/engine/core/protocol-sniff.ts"
import { engineTitleTurnHint, stripEngineStatusPrefix } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { classifyScreen } from "@sma1lboy/rove-core/engine/screen/screen-state.ts"

describe("pi-family terminal titles", () => {
  it("reads omp's run-state separator", () => {
    expect(engineTitleTurnHint("omp", "π ⠋ Fix the sidebar")).toBe("working")
    expect(engineTitleTurnHint("omp", "π ⠏ Fix the sidebar")).toBe("working")
    for (const frame of ["⢰", "⡆", "◔", "⠠", "|"]) {
      const title = `π ${frame} \u{F000E} TEAM: Fix the sidebar`
      expect(engineTitleTurnHint("omp", title)).toBe("working")
      expect(sniffProtocolFromTitle(title)).toBe("omp")
      expect(stripEngineStatusPrefix(title, "omp")).toBe("TEAM: Fix the sidebar")
    }
    expect(engineTitleTurnHint("omp", "π > Fix the sidebar")).toBe("rest")
    expect(engineTitleTurnHint("omp", "π ! Fix the sidebar")).toBeNull()
  })

  it("strips the brand and the state so the tab is named after the session", () => {
    expect(stripEngineStatusPrefix("π ⠋ Fix the sidebar", "omp")).toBe("Fix the sidebar")
    expect(stripEngineStatusPrefix("π > Fix the sidebar", "omp")).toBe("Fix the sidebar")
    expect(stripEngineStatusPrefix("π - Fix the sidebar - rove", "pi")).toBe("Fix the sidebar - rove")
  })

  it("gives the protocol sniffer one unambiguous glyph per family id", () => {
    expect(sniffProtocolFromTitle("π ⠋ Fix the sidebar")).toBe("omp")
    expect(sniffProtocolFromTitle("π > Fix the sidebar")).toBe("omp")
    expect(sniffProtocolFromTitle("π - Fix the sidebar - rove")).toBe("pi")
  })
})

describe("pi-family screen manifests", () => {
  it("classifies omp's approval prompt as blocked, and its rest footer as idle", () => {
    const blocked = [
      "  󱊷 Running echo command",
      "╭─ Allow tool: bash ──────────────╮",
      "│ Command: echo hello              │",
      "│  ❯ Approve                       │",
      "│    Deny                          │",
      " ⠏ 28s · DeepSeek V4.1 Flash · work ·",
    ].join("\n")
    expect(classifyScreen(OMP_SCREEN_MANIFEST, blocked)).toBe("blocked")

    const working = ["❯ ", "⠦ 10s · DeepSeek V4.1 Flash · rove-probe/work ·"].join("\n")
    expect(classifyScreen(OMP_SCREEN_MANIFEST, working)).toBe("working")

    const idle = ["❯ ", " · 󰪣 DeepSeek V4.1 Flash ·  rove-probe/work ·"].join("\n")
    expect(classifyScreen(OMP_SCREEN_MANIFEST, idle)).toBe("idle")
  })

  it("classifies pi's trust gate as blocked and a running turn as working", () => {
    const trust = [
      " Trust project folder?",
      " /private/tmp/rove-probe/trust",
      " → Trust",
      "   Do not trust",
      " ↑↓ navigate  enter select  escape/ctrl+c cancel",
    ].join("\n")
    expect(classifyScreen(PI_SCREEN_MANIFEST, trust)).toBe("blocked")

    expect(classifyScreen(PI_SCREEN_MANIFEST, " ⠴ Working...")).toBe("working")
    expect(classifyScreen(PI_SCREEN_MANIFEST, "/private/tmp/work (main)\n↑8.8k ↓40 R8.6k 3.4%/256k (auto)")).toBe(
      "idle",
    )
  })
})

describe("pi-family session store", () => {
  const deps: PiHistoryDeps = {
    home: () => "/Users/me",
    env: () => undefined,
    tmpdir: () => "/private/tmp",
    realpath: (p) => p,
    readdir: async () => [],
    stat: async () => null,
    readFile: async () => null,
  }

  it("derives omp's home-, temp- and absolute-form directories", () => {
    expect(sessionDirNamesForWorktree("omp", "/Users/me/i/rove", deps)).toEqual(["-i-rove", "--Users-me-i-rove--"])
    expect(sessionDirNamesForWorktree("omp", "/private/tmp/x", deps)).toEqual(["-tmp-x", "--private-tmp-x--"])
    expect(sessionDirNamesForWorktree("omp", "/opt/src", deps)).toEqual(["--opt-src--"])
  })

  it("reads the session id off the <timestamp>_<uuid>.jsonl name", () => {
    expect(sessionIdFromFileName("2026-09-11T04-18-04-066Z_01a08eaf-d8a2-7000-ab94-23faf1c1d1c2.jsonl")).toBe(
      "01a08eaf-d8a2-7000-ab94-23faf1c1d1c2",
    )
    expect(sessionIdFromFileName("notes.txt")).toBeNull()
  })

  it("lists a worktree's sessions oldest-first and mtime-reads the newest", async () => {
    const files: Record<string, string[]> = {
      "--Users-me-i-rove--": ["2026-01-02_b.jsonl", "2026-01-01_a.jsonl"],
    }
    const withFiles: PiHistoryDeps = {
      ...deps,
      readdir: async (dir) => (basename(dir) === "sessions" ? ["--Users-me-i-rove--"] : (files[basename(dir)] ?? [])),
      stat: async (file) => ({ mtimeMs: file.endsWith("2026-01-02_b.jsonl") ? 200 : 100, isFile: true }),
    }
    expect(await listSessionIdsForWorktree("pi", "/Users/me/i/rove", withFiles)).toEqual(["a", "b"])
    expect(await latestTranscriptMtimeForWorktree("pi", "/Users/me/i/rove", withFiles)).toBe(200)
    expect(await transcriptPath("pi", "b", "/Users/me/i/rove", withFiles)).toContain("2026-01-02_b.jsonl")
  })
})

describe("pi-family session parsing", () => {
  it("folds messages, tool calls and thinking into neutral blocks", () => {
    const raw = [
      JSON.stringify({ type: "session", version: 3, id: "s1", timestamp: "2026-01-01T00:00:00.000Z" }),
      JSON.stringify({
        type: "message",
        id: "m1",
        timestamp: "2026-01-01T00:00:01.000Z",
        message: { role: "user", content: [{ type: "text", text: "hi" }], timestamp: 1 },
      }),
      JSON.stringify({
        type: "message",
        id: "m2",
        timestamp: "2026-01-01T00:00:02.000Z",
        message: {
          role: "assistant",
          content: [
            { type: "thinking", thinking: "hmm" },
            { type: "toolCall", id: "t1", name: "bash", arguments: { command: "ls" } },
          ],
          timestamp: 2,
        },
      }),
      JSON.stringify({
        type: "message",
        id: "m3",
        timestamp: "2026-01-01T00:00:03.000Z",
        message: {
          role: "toolResult",
          toolCallId: "t1",
          toolName: "bash",
          content: "ok",
          isError: false,
          timestamp: 3,
        },
      }),
      JSON.stringify({ type: "custom", customType: "rove", data: {} }),
    ].join("\n")

    const messages = parsePiSessionJsonl(raw, "s1")
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant", "assistant"])
    expect(messages[1]?.blocks).toEqual([
      { type: "thinking", text: "hmm" },
      { type: "tool_call", callId: "t1", name: "bash", input: { command: "ls" } },
    ])
    expect(messages[2]?.blocks).toEqual([{ type: "tool_result", callId: "t1", output: "ok", isError: false }])
    expect(messages[0]?.sessionId).toBe("s1")
  })

  it("keeps a torn append out of the transcript instead of dropping the file", () => {
    const raw = [
      JSON.stringify({
        type: "message",
        id: "m1",
        timestamp: "2026-01-01T00:00:01.000Z",
        message: { role: "user", content: "one" },
      }),
      '{"type":"message","id":"m2","message":{"role":"assistant"',
    ].join("\n")
    const messages = parsePiSessionJsonl(raw, "s1")
    expect(messages).toHaveLength(1)
    expect(messages[0]?.blocks).toEqual([{ type: "text", text: "one" }])
  })

  it("reads the context omp recorded for its last prompt, split into system and messages", () => {
    const turn = (id: string, usage: object, contextSnapshot?: object) =>
      JSON.stringify({ type: "message", id, message: { role: "assistant", content: "x", usage, contextSnapshot } })
    const omp = [
      turn("a1", { input: 2, output: 5, cacheWrite: 25714 }, { promptTokens: 25716, nonMessageTokens: 21927 }),
      turn("a2", { input: 3, output: 9, cacheRead: 40000 }, { promptTokens: 86600, nonMessageTokens: 22000 }),
    ].join("\n")
    const usage = parsePiSessionRaw("f", omp, "s1").usageMetrics
    expect(usage?.context_tokens).toBe(86600)
    expect(usage?.context_tokens_approximate).toBeUndefined()
    expect(usage?.context_parts).toEqual([
      { key: "system", tokens: 22000 },
      { key: "messages", tokens: 64600 },
    ])
    const pi = parsePiSessionRaw("f", turn("a1", { input: 100, output: 5, cacheRead: 900 }), "s1").usageMetrics
    expect(pi?.context_tokens).toBe(1000)
    expect(pi?.context_tokens_approximate).toBe(true)
    expect(pi?.context_parts).toBeUndefined()
  })
})

describe("pi-family spilled prompt references", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("expands a long-prompt file reference back to the full message", () => {
    const home = join(tmpHome, "spill-home")
    vi.stubEnv("ROVE_HOME_DIR", home)
    const dir = join(home, ".rove", "attachments")
    mkdirSync(dir, { recursive: true })
    const path = join(dir, "paste-20261226-deadbeef.md")
    const body = `HEAD\n${"middle line of the original long message\n".repeat(120)}TAIL`
    writeFileSync(path, body)
    const reference = `The message is too long to paste into the input box. Its full text is saved at:\n${path}\n\nRead that file in full; it is the message for this turn.`
    const raw = JSON.stringify({
      type: "message",
      id: "m1",
      timestamp: "2026-01-01T00:00:00.000Z",
      message: { role: "user", content: [{ type: "text", text: reference }] },
    })

    const messages = parsePiSessionJsonl(raw, "s1")

    expect(messages[0]?.blocks).toEqual([{ type: "text", text: body }])
  })

  it("leaves the reference as text when the saved prompt is gone", () => {
    const home = join(tmpHome, "spill-missing")
    vi.stubEnv("ROVE_HOME_DIR", home)
    const path = join(home, ".rove", "attachments", "paste-20261226-missing.md")
    const reference = `The message is too long to paste into the input box. Its full text is saved at:\n${path}\n\nRead that file in full; it is the message for this turn.`
    const raw = JSON.stringify({
      type: "message",
      id: "m1",
      timestamp: "2026-01-01T00:00:00.000Z",
      message: { role: "user", content: [{ type: "text", text: reference }] },
    })

    const messages = parsePiSessionJsonl(raw, "s1")

    expect(messages[0]?.blocks).toEqual([{ type: "text", text: reference }])
  })
})

describe("pi-family session store, default deps", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("finds an omp session from the home-relative directory omp writes", async () => {
    const agentDir = join(tmpHome, ".omp", "agent")
    const sessionDir = join(agentDir, "sessions", "-i-rove")
    mkdirSync(sessionDir, { recursive: true })
    const file = join(sessionDir, "2026-01-01T00-00-00-000Z_aaaa-bbbb.jsonl")
    writeFileSync(
      file,
      `${JSON.stringify({ type: "message", id: "m1", timestamp: "2026-01-01T00:00:00.000Z", message: { role: "user", content: "hi" } })}\n`,
    )
    vi.stubEnv("PI_CODING_AGENT_DIR", agentDir)

    const worktree = join(tmpHome, "i", "rove")
    mkdirSync(worktree, { recursive: true })
    expect(await listSessionIdsForWorktree("omp", worktree)).toEqual(["aaaa-bbbb"])
    expect(await transcriptPath("omp", "aaaa-bbbb", worktree)).toBe(file)
    expect(await latestTranscriptMtimeForWorktree("omp", worktree)).toBeGreaterThan(0)
    expect((await readHistory("omp", "aaaa-bbbb"))[0]?.blocks).toEqual([{ type: "text", text: "hi" }])
  })
})
