import {
  ClaudeTurnDetector,
  CodexTurnDetector,
  latestClaudeCompletionMarkerFromJsonl,
  latestCodexCompletionMarkerFromJsonl,
} from "@sma1lboy/rove-core/engine/hooks/turn-detector.ts"
import { describe, expect, test } from "vitest"

describe("latestCodexCompletionMarkerFromJsonl", () => {
  test("uses turn.completed as the completion marker (legacy exec --json stream)", () => {
    const raw = [
      JSON.stringify({ type: "response_item", timestamp: "2026-05-29T01:00:00.000Z" }),
      JSON.stringify({ type: "turn.completed", timestamp: "2026-05-29T01:00:03.000Z", usage: { input_tokens: 1 } }),
    ].join("\n")
    const marker = latestCodexCompletionMarkerFromJsonl(raw, "rollout")
    expect(marker?.source).toBe("codex")
    expect(marker?.timestampMs).toBe(Date.parse("2026-05-29T01:00:03.000Z"))
  })

  test("recognizes an event_msg task_complete as the completion marker (real rollout)", () => {
    const raw = [
      JSON.stringify({ type: "response_item", timestamp: "2026-05-29T01:00:00.000Z", payload: { type: "message" } }),
      JSON.stringify({ type: "event_msg", timestamp: "2026-05-29T01:00:05.000Z", payload: { type: "task_complete" } }),
    ].join("\n")
    const marker = latestCodexCompletionMarkerFromJsonl(raw, "rollout")
    expect(marker?.source).toBe("codex")
    expect(marker?.timestampMs).toBe(Date.parse("2026-05-29T01:00:05.000Z"))
  })

  test("ignores non-completion event_msg records (token_count, etc.)", () => {
    const raw = JSON.stringify({
      type: "event_msg",
      timestamp: "2026-05-29T01:00:07.000Z",
      payload: { type: "token_count", info: null },
    })
    expect(latestCodexCompletionMarkerFromJsonl(raw)).toBeNull()
  })
})

describe("latestClaudeCompletionMarkerFromJsonl", () => {
  const assistant = (ts: string, stopReason?: string) =>
    JSON.stringify({
      type: "assistant",
      timestamp: ts,
      message: {
        role: "assistant",
        ...(stopReason ? { stop_reason: stopReason } : {}),
        content: [{ type: "text", text: "done" }],
      },
    })
  const toolUse = (ts: string) =>
    JSON.stringify({
      type: "assistant",
      timestamp: ts,
      message: {
        role: "assistant",
        stop_reason: "tool_use",
        content: [{ type: "tool_use", id: "tu_1", name: "Bash", input: {} }],
      },
    })

  test("uses a turn-ending assistant record as the completion marker", () => {
    const raw = [
      JSON.stringify({
        type: "user",
        timestamp: "2026-05-29T01:00:00.000Z",
        message: { role: "user", content: "hi" },
      }),
      assistant("2026-05-29T01:00:04.000Z", "end_turn"),
    ].join("\n")
    const marker = latestClaudeCompletionMarkerFromJsonl(raw, "session")
    expect(marker?.source).toBe("claude")
    expect(marker?.timestampMs).toBe(Date.parse("2026-05-29T01:00:04.000Z"))
  })

  test("a mid-turn tool_use record is NOT a completion", () => {
    expect(latestClaudeCompletionMarkerFromJsonl(toolUse("2026-05-29T01:00:05.000Z"), "session")).toBeNull()
  })

  test("a multi-tool-use turn yields exactly one marker, at the turn end", () => {
    const raw = [
      JSON.stringify({ type: "user", timestamp: "2026-05-29T01:00:00.000Z", message: { role: "user", content: "go" } }),
      toolUse("2026-05-29T01:00:01.000Z"),
      toolUse("2026-05-29T01:00:02.000Z"),
      assistant("2026-05-29T01:00:09.000Z", "end_turn"),
    ].join("\n")
    const marker = latestClaudeCompletionMarkerFromJsonl(raw, "session")
    expect(marker?.timestampMs).toBe(Date.parse("2026-05-29T01:00:09.000Z"))
  })

  test("pause_turn and a missing stop_reason are both mid-turn", () => {
    expect(latestClaudeCompletionMarkerFromJsonl(assistant("2026-05-29T01:00:07.000Z", "pause_turn"))).toBeNull()
    expect(latestClaudeCompletionMarkerFromJsonl(assistant("2026-05-29T01:00:08.000Z"))).toBeNull()
  })
})

describe("ClaudeTurnDetector mtime gating", () => {
  const record = (ts: string) =>
    JSON.stringify({
      type: "assistant",
      timestamp: ts,
      message: { role: "assistant", stop_reason: "end_turn", content: [] },
    })

  test("skips re-reading transcripts whose mtime is unchanged, and returns the identical marker", async () => {
    const reads: string[] = []
    let mtime = 1000
    const detector = new ClaudeTurnDetector({
      listSessionFiles: async () => [{ sessionId: "s1", path: "/p/s1.jsonl", mtimeMs: mtime }],
      readFile: async (p) => {
        reads.push(p)
        return record("2026-05-29T01:00:04.000Z")
      },
    })

    const first = await detector.latestCompletion("/wt")
    const second = await detector.latestCompletion("/wt")
    expect(reads).toHaveLength(1)
    expect(second).toEqual(first)

    mtime = 2000
    await detector.latestCompletion("/wt")
    expect(reads).toHaveLength(2)
  })

  test("never trusts mtime 0 (the lister's stat failed) as a cache key", async () => {
    const reads: string[] = []
    const detector = new ClaudeTurnDetector({
      listSessionFiles: async () => [{ sessionId: "s1", path: "/p/s1.jsonl", mtimeMs: 0 }],
      readFile: async (p) => {
        reads.push(p)
        return record("2026-05-29T01:00:04.000Z")
      },
    })
    await detector.latestCompletion("/wt")
    await detector.latestCompletion("/wt")
    expect(reads).toHaveLength(2)
  })
})

describe("ClaudeTurnDetector latestActivityInFile", () => {
  const record = (ts: string) =>
    JSON.stringify({
      type: "assistant",
      timestamp: ts,
      message: { role: "assistant", stop_reason: "end_turn", content: [] },
    })

  test("reads ONLY the given transcript — never the worktree listing", async () => {
    const detector = new ClaudeTurnDetector({
      listSessionFiles: async () => {
        throw new Error("worktree scan must not run for a session-scoped probe")
      },
      readFile: async () => record("2026-05-29T01:00:04.000Z"),
      statMtimeMs: async () => 1234,
    })
    const scan = await detector.latestActivityInFile("/p/own.jsonl")
    expect(scan?.mtimeMs).toBe(1234)
    expect(scan?.marker?.id).toContain("/p/own.jsonl")
  })

  test("null (fall back to the worktree scan) when the transcript is gone", async () => {
    const detector = new ClaudeTurnDetector({
      listSessionFiles: async () => [],
      readFile: async () => "",
      statMtimeMs: async () => 0,
    })
    expect(await detector.latestActivityInFile("/p/gone.jsonl")).toBeNull()
  })
})

describe("CodexTurnDetector mtime gating", () => {
  test("skips re-reading the matched rollout when its mtime is unchanged", async () => {
    const reads: string[] = []
    let mtime = 1000
    const detector = new CodexTurnDetector({
      findLatestRollout: async () => ({ path: "/r/rollout.jsonl", mtimeMs: mtime }),
      readFile: async (p) => {
        reads.push(p)
        return JSON.stringify({ type: "turn.completed", timestamp: "2026-05-29T01:00:03.000Z", usage: {} })
      },
    })

    const first = await detector.latestCompletion("/wt")
    const second = await detector.latestCompletion("/wt")
    expect(reads).toHaveLength(1)
    expect(second).toEqual(first)
    expect(first?.source).toBe("codex")

    mtime = 2000
    await detector.latestCompletion("/wt")
    expect(reads).toHaveLength(2)
  })
})

describe("ClaudeTurnDetector on a real transcript file", () => {
  const done = (ts: string) =>
    `${JSON.stringify({ type: "assistant", timestamp: ts, message: { role: "assistant", stop_reason: "end_turn", content: [] } })}\n`
  const user = (ts: string) =>
    `${JSON.stringify({ type: "user", timestamp: ts, message: { role: "user", content: "hi" } })}\n`

  async function fixture() {
    const { mkdtemp, writeFile, appendFile, stat, truncate, rename } = await import("node:fs/promises")
    const { tmpdir } = await import("node:os")
    const { join } = await import("node:path")
    const dir = await mkdtemp(join(tmpdir(), "turns-"))
    const file = join(dir, "s.jsonl")
    const detector = new ClaudeTurnDetector()
    const scan = () => detector.latestActivityInFile(file)
    const wholeFile = async () => {
      const { readFile } = await import("node:fs/promises")
      return latestClaudeCompletionMarkerFromJsonl(await readFile(file, "utf8"), file, (await stat(file)).mtimeMs)
    }
    return { file, dir, join, scan, wholeFile, writeFile, appendFile, truncate, rename }
  }

  test("an appended completion moves the marker, and it matches a whole-file parse", async () => {
    const f = await fixture()
    await f.writeFile(f.file, user("2026-05-29T01:00:00.000Z") + done("2026-05-29T01:00:01.000Z"))
    const first = await f.scan()
    expect(first?.marker).toEqual(await f.wholeFile())
    await f.appendFile(f.file, user("2026-05-29T01:00:02.000Z") + done("2026-05-29T01:00:03.000Z"))
    const second = await f.scan()
    expect(second?.marker?.timestampMs).toBe(Date.parse("2026-05-29T01:00:03.000Z"))
    expect(second?.marker).toEqual(await f.wholeFile())
  })

  test("a line without its newline yet waits for the next read", async () => {
    const f = await fixture()
    await f.writeFile(f.file, done("2026-05-29T01:00:01.000Z"))
    const line = done("2026-05-29T01:00:05.000Z")
    await f.appendFile(f.file, line.slice(0, 40))
    expect((await f.scan())?.marker?.timestampMs).toBe(Date.parse("2026-05-29T01:00:01.000Z"))
    await f.appendFile(f.file, line.slice(40))
    expect((await f.scan())?.marker).toEqual(await f.wholeFile())
    expect((await f.scan())?.marker?.timestampMs).toBe(Date.parse("2026-05-29T01:00:05.000Z"))
  })

  test("a truncated or replaced transcript is scanned again from the start", async () => {
    const f = await fixture()
    await f.writeFile(f.file, done("2026-05-29T01:00:08.000Z") + done("2026-05-29T01:00:09.000Z"))
    expect((await f.scan())?.marker?.timestampMs).toBe(Date.parse("2026-05-29T01:00:09.000Z"))
    await f.truncate(f.file, 0)
    await f.appendFile(f.file, done("2026-05-29T01:00:02.000Z"))
    expect((await f.scan())?.marker).toEqual(await f.wholeFile())
    const other = f.join(f.dir, "other.jsonl")
    await f.writeFile(
      other,
      user("2026-05-29T01:00:00.000Z") + done("2026-05-29T01:00:03.000Z") + user("2026-05-29T01:00:04.000Z"),
    )
    await f.rename(other, f.file)
    expect((await f.scan())?.marker).toEqual(await f.wholeFile())
    expect((await f.scan())?.marker?.timestampMs).toBe(Date.parse("2026-05-29T01:00:03.000Z"))
  })
})
