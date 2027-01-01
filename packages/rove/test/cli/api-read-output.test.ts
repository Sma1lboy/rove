import { readAnswered, readFinalMessage } from "@sma1lboy/rove-api/cli/api/tabs/read-output-final.ts"
import {
  DEFAULT_PAGE_MESSAGES,
  DEFAULT_TAIL_LINES,
  MAX_PAGE_MESSAGES,
  type ReadOutputDeps,
  type ReadOutputEnvelope,
  STRING_CLIP_CHARS,
  TERMINAL_TAIL_BYTES,
  TERMINAL_TAIL_LINES,
  type TerminalPeekPage,
  boundedTail,
  clipStrings,
  readTaskOutput,
} from "@sma1lboy/rove-api/cli/api/tabs/read-output.ts"
import type { EngineHistoryReader } from "@sma1lboy/rove-core/engine/core/registry.ts"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import { beforeEach, describe, expect, it } from "vitest"
import { expectApiError } from "./api-handler-fixtures.ts"

const WORKTREE = "/wt/task-1"

function msg(text: string): Message {
  return {
    role: "assistant",
    blocks: [{ type: "text", text }] as unknown as Message["blocks"],
    timestamp: "2026-07-27T00:00:00Z",
    sessionId: "s-current",
  }
}

function fakeHistory(
  sessions: readonly string[],
  bySession: Record<string, readonly Message[]>,
  calls?: string[],
): EngineHistoryReader {
  return {
    async listSessionIdsForWorktree() {
      calls?.push("list")
      return sessions
    },
    async transcriptPath() {
      return null
    },
    async readHistory(sessionId) {
      calls?.push(`read:${sessionId}`)
      return [...(bySession[sessionId] ?? [])]
    },
    async latestTranscriptMtimeForWorktree() {
      return 0
    },
  }
}

function noTerminal(): ReadOutputDeps["peekTerminal"] {
  return async () => null
}

function fakeTerminal(pages: {
  pid: number | null
  offset: number
  text: string
  sinceValid?: boolean
  live?: boolean
}): { peek: ReadOutputDeps["peekTerminal"]; offsets: Array<number | undefined>; tabs: Array<string | undefined> } {
  const offsets: Array<number | undefined> = []
  const tabs: Array<string | undefined> = []
  const peek: ReadOutputDeps["peekTerminal"] = async (tab, sinceOffset) => {
    tabs.push(tab)
    offsets.push(sinceOffset)
    return {
      pid: pages.pid,
      offset: pages.offset,
      text: pages.text,
      sinceValid: pages.sinceValid ?? true,
      live: pages.live ?? true,
    } satisfies TerminalPeekPage
  }
  return { peek, offsets, tabs }
}

function deps(
  history: EngineHistoryReader | null,
  peekTerminal: ReadOutputDeps["peekTerminal"],
  tabHistory: ReadOutputDeps["tabHistory"] = () => null,
): ReadOutputDeps {
  return { history, peekTerminal, tabHistory }
}

function texts(p: ReadOutputEnvelope): Array<string | undefined> {
  return (p.history?.messages ?? []).map((m) => (m as { blocks: Array<{ text: string }> }).blocks[0]?.text)
}

async function read(
  d: ReadOutputDeps,
  over: Partial<{
    taskId: string
    worktree: string | null
    source: "auto" | "history" | "terminal"
    tab: string
    cursor: string
    limit: number
  }> = {},
): Promise<ReadOutputEnvelope> {
  return readTaskOutput(
    {
      taskId: over.taskId ?? "t1",
      worktree: over.worktree === undefined ? WORKTREE : over.worktree,
      source: over.source ?? "auto",
      tab: over.tab,
      cursor: over.cursor,
      limit: over.limit,
    },
    d,
  )
}

describe("read-output history paging", () => {
  const messages = Array.from({ length: 100 }, (_, i) => msg(`m${i}`))
  const history = fakeHistory(["s-old", "s-current"], { "s-current": messages })

  it("opens on the newest page of the newest session and walks back through olderCursor", async () => {
    const d = deps(history, noTerminal())
    const p1 = await read(d)
    expect(p1.source).toBe("history")
    expect(p1.fallbackReason).toBeNull()
    expect(p1.history?.sessionId).toBe("s-current")
    expect(p1.history?.returnedMessageCount).toBe(DEFAULT_PAGE_MESSAGES)
    expect(p1.history?.totalMessages).toBe(100)
    expect(p1.history?.firstIndex).toBe(60)
    expect(texts(p1).at(-1)).toBe("m99")

    const p2 = await read(d, { cursor: p1.olderCursor ?? undefined })
    const p3 = await read(d, { cursor: p2.olderCursor ?? undefined })
    expect([p3, p2, p1].flatMap(texts)).toEqual(messages.map((_, i) => `m${i}`))
    expect(p3.history?.returnedMessageCount).toBe(20)
    expect(p3.history?.firstIndex).toBe(0)
    expect(p3.olderCursor).toBeNull()
  })

  it("the forward cursor is a poll point: empty until the session appends, then only the new messages", async () => {
    const live = [msg("a"), msg("b")]
    const d = deps(fakeHistory(["s-current"], { "s-current": live }), noTerminal())
    const p1 = await read(d)
    expect(texts(p1)).toEqual(["a", "b"])

    const idle = await read(d, { cursor: p1.cursor ?? undefined })
    expect(idle.history?.returnedMessageCount).toBe(0)
    expect(idle.cursor).toBeTruthy()

    live.push(msg("c"))
    const next = await read(d, { cursor: idle.cursor ?? undefined })
    expect(texts(next)).toEqual(["c"])
    expect(next.history?.firstIndex).toBe(2)
  })

  it("clamps --limit to the page cap", async () => {
    const p = await read(deps(history, noTerminal()), { limit: 500 })
    expect(p.history?.returnedMessageCount).toBe(MAX_PAGE_MESSAGES)
  })

  it("cuts a page short on the byte budget, keeps the newest, and the older page resumes right before it", async () => {
    const big = Array.from({ length: 30 }, (_, i) => msg("x".repeat(15_000) + i))
    const d = deps(fakeHistory(["s-current"], { "s-current": big }), noTerminal())
    const p = await read(d)
    const n = p.history?.returnedMessageCount ?? 0
    expect(p.history?.limited).toBe(true)
    expect(n).toBeGreaterThan(0)
    expect(n).toBeLessThan(30)
    expect(texts(p).at(-1)?.endsWith("29")).toBe(true)
    const older = await read(d, { cursor: p.olderCursor ?? undefined })
    expect(
      texts(older)
        .at(-1)
        ?.endsWith(String(29 - n)),
    ).toBe(true)
  })

  it("finds the last thing the engine said behind a page of tool calls", async () => {
    const call = { ...msg(""), blocks: [{ type: "tool_call", callId: "c", name: "Bash", input: {} }] } as Message
    const d = deps(
      fakeHistory(["s-current"], { "s-current": [msg("earlier"), msg("the verdict"), ...Array(60).fill(call)] }),
      noTerminal(),
    )
    const final = await readFinalMessage(await read(d), (cursor) => read(d, { cursor }))
    expect(final).toMatchObject({ index: 1, text: "the verdict" })
  })

  it("lists what the person answered in the turn, and not a question that is open or was declined", async () => {
    const blocks = (role: Message["role"], ...list: object[]) =>
      ({ ...msg(""), role, blocks: list }) as unknown as Message
    const ask = (callId: string, question: string) =>
      blocks("assistant", { type: "tool_call", callId, name: "AskUserQuestion", input: { questions: [{ question }] } })
    const reply = (callId: string, output: string, isError = false) =>
      blocks("user", { type: "tool_result", callId, output, isError })
    const work = Array.from({ length: 50 }, () =>
      blocks("assistant", { type: "tool_call", callId: "b", name: "Bash", input: {} }),
    )
    const prompt = blocks("user", { type: "text", text: "mark what is sold out, ask me if unsure" })
    const said = [
      ask("old", "An earlier question?"),
      reply("old", "earlier"),
      ...Array.from({ length: 50 }, () => msg("…")),
      prompt,
      ask("q1", "How should it look?"),
      reply("q1", '"How should it look?"="Grey"'),
      ask("q2", "Publish it?"),
      reply("q2", "The user declined", true),
      ...work,
      ask("q3", "Anything else?"),
      msg("Done, it is grey."),
    ]
    const d = deps(fakeHistory(["s-current"], { "s-current": said }), noTerminal())
    const answered = await readAnswered(await read(d), (cursor) => read(d, { cursor }))
    expect(answered).toEqual([
      { at: prompt.timestamp, questions: ["How should it look?"], answer: '"How should it look?"="Grey"' },
    ])
  })

  it("gives a bot's final words without reaction markers, stepping past a marker alone", async () => {
    const final = async (texts: string[], bot: boolean) => {
      const d = deps(fakeHistory(["s-current"], { "s-current": texts.map(msg) }), noTerminal())
      return (await readFinalMessage(await read(d), (cursor) => read(d, { cursor }), { bot }))?.text
    }
    expect(await final(["[react 🎉]\nCongrats", "[react 👌]"], true)).toBe("Congrats")
    expect(await final(["earlier", "[react 🦄]\nHi"], true)).toBe("Hi")
    expect(await final(["earlier", "[react 👀]\n[quiet]"], true)).toBe("[quiet]")
    expect(await final(["[react 👌]"], false)).toBe("[react 👌]")
  })

  it("clips the middle of a long string on code-point boundaries, keeping both ends", () => {
    const half = STRING_CLIP_CHARS / 2
    const value = `${"y".repeat(half - 1)}😀${"z".repeat(10)}😀${"w".repeat(half - 1)}`
    const clipped = clipStrings({ text: value }) as { text: string }
    expect(Buffer.from(clipped.text, "utf8").toString("utf8")).toBe(clipped.text)
    expect(clipped.text).not.toContain("�")
    expect(clipped.text).toBe(`${"y".repeat(half - 1)}😀…[10 chars clipped]…😀${"w".repeat(half - 1)}`)
  })
})

describe("read-output fallback labeling", () => {
  it("labels engine_unsupported when the adapter ships no reader", async () => {
    const p = await read(deps(null, noTerminal()))
    expect(p.source).toBe("terminal")
    expect(p.fallbackReason).toBe("engine_unsupported")
    expect(p.terminal?.tail).toEqual([])
    expect(p.cursor).toBeNull()
    expect(p.warnings.length).toBe(1)
  })

  it("labels history_missing when the worktree has no sessions (or no worktree)", async () => {
    const p = await read(deps(fakeHistory([], {}), noTerminal()))
    expect(p.fallbackReason).toBe("history_missing")
    const p2 = await read(deps(fakeHistory(["s"], {}), noTerminal()), { worktree: null })
    expect(p2.fallbackReason).toBe("history_missing")
  })

  it("labels history_unreadable when the reader throws", async () => {
    const broken: EngineHistoryReader = {
      listSessionIdsForWorktree: async () => {
        throw new Error("boom")
      },
      readHistory: async () => [],
      transcriptPath: async () => null,
      latestTranscriptMtimeForWorktree: async () => 0,
    }
    const p = await read(deps(broken, noTerminal()))
    expect(p.fallbackReason).toBe("history_unreadable")
  })

  it("--source history returns a typed error instead of falling back", async () => {
    await expectApiError(() => read(deps(null, noTerminal()), { source: "history" }), "HISTORY_REQUIRED")
  })

  it("--source terminal never probes history and carries no fallbackReason", async () => {
    const calls: string[] = []
    const history = fakeHistory(["s-current"], { "s-current": [msg("hi")] }, calls)
    const t = fakeTerminal({ pid: 42, offset: 10, text: "hello\n" })
    const p = await read(deps(history, t.peek), { source: "terminal" })
    expect(p.source).toBe("terminal")
    expect(p.fallbackReason).toBeNull()
    expect(p.terminal?.tail).toContain("hello")
    expect(calls).toEqual([])
  })
})

describe("read-output cursor rules", () => {
  const history = fakeHistory(["s-current"], { "s-current": [msg("a"), msg("b")] })

  it("rejects garbage and mismatched-task cursors", async () => {
    const d = deps(history, noTerminal())
    await expectApiError(() => read(d, { cursor: "not-a-cursor!!" }), "CURSOR_INVALID")
    const p = await read(d)
    await expectApiError(() => read(d, { cursor: p.cursor ?? undefined, taskId: "other" }), "CURSOR_TASK_MISMATCH")
  })

  it("rejects a cursor whose pinned source conflicts with an explicit --source", async () => {
    const d = deps(history, noTerminal())
    const p = await read(d)
    await expectApiError(() => read(d, { cursor: p.cursor ?? undefined, source: "terminal" }), "CURSOR_INVALID")
  })

  it("returns SOURCE_CHANGED when the pinned session was replaced", async () => {
    const d = deps(history, noTerminal())
    const p = await read(d)
    const replaced = deps(fakeHistory(["s-current", "s-new"], { "s-new": [msg("n")] }), noTerminal())
    await expectApiError(() => read(replaced, { cursor: p.cursor ?? undefined }), "SOURCE_CHANGED")
  })

  it("returns SOURCE_CHANGED when the pinned transcript shrank", async () => {
    const long = fakeHistory(["s-current"], { "s-current": Array.from({ length: 5 }, (_, i) => msg(`m${i}`)) })
    const p = await read(deps(long, noTerminal()))
    const shrunk = deps(fakeHistory(["s-current"], { "s-current": [msg("m0")] }), noTerminal())
    await expectApiError(() => read(shrunk, { cursor: p.cursor ?? undefined }), "SOURCE_CHANGED")
  })

  it("terminal cursors pin the process incarnation", async () => {
    const t1 = fakeTerminal({ pid: 42, offset: 100, text: "one\n" })
    const d1 = deps(null, t1.peek)
    const p1 = await read(d1, { source: "terminal" })
    expect(t1.offsets).toEqual([undefined])

    const t2 = fakeTerminal({ pid: 42, offset: 160, text: "two\n" })
    const p2 = await read(deps(null, t2.peek), { cursor: p1.cursor ?? undefined })
    expect(t2.offsets).toEqual([100])
    expect(p2.terminal?.tail).toContain("two")

    const t3 = fakeTerminal({ pid: 43, offset: 5, text: "other\n" })
    await expectApiError(() => read(deps(null, t3.peek), { cursor: p2.cursor ?? undefined }), "SOURCE_CHANGED")

    await expectApiError(() => read(deps(null, noTerminal()), { cursor: p2.cursor ?? undefined }), "SOURCE_CHANGED")
  })

  it("warns (not errors) when the ring trimmed past the pinned offset", async () => {
    const t1 = fakeTerminal({ pid: 42, offset: 100, text: "one\n" })
    const p1 = await read(deps(null, t1.peek), { source: "terminal" })
    const trimmed = fakeTerminal({ pid: 42, offset: 900, text: "late\n", sinceValid: false })
    const p2 = await read(deps(null, trimmed.peek), { cursor: p1.cursor ?? undefined })
    expect(p2.warnings.some((w) => w.includes("gap"))).toBe(true)
  })

  it("keeps the fallback label across terminal-cursor continuations", async () => {
    const t = fakeTerminal({ pid: 42, offset: 10, text: "x\n" })
    const p1 = await read(deps(null, t.peek))
    expect(p1.fallbackReason).toBe("engine_unsupported")
    const p2 = await read(deps(null, fakeTerminal({ pid: 42, offset: 20, text: "y\n" }).peek), {
      cursor: p1.cursor ?? undefined,
    })
    expect(p2.fallbackReason).toBe("engine_unsupported")
  })

  it("never leaks paths: cursors and envelopes carry no worktree or transcript path", async () => {
    const p = await read(deps(history, noTerminal()))
    const decoded = Buffer.from(p.cursor ?? "", "base64url").toString("utf8")
    expect(decoded).not.toContain(WORKTREE)
    expect(decoded).not.toContain("/")
    expect(JSON.stringify(p)).not.toContain(WORKTREE)
  })
})

describe("read-output --tab (tab-precise terminal reads)", () => {
  it("reads the exact tab without probing history and carries no fallbackReason", async () => {
    const calls: string[] = []
    const history = fakeHistory(["s-current"], { "s-current": [msg("hi")] }, calls)
    const t = fakeTerminal({ pid: 42, offset: 10, text: "tab-3 screen\n" })
    const p = await read(deps(history, t.peek), { tab: "tab-3" })
    expect(p.source).toBe("terminal")
    expect(p.fallbackReason).toBeNull()
    expect(p.terminal?.tab).toBe("tab-3")
    expect(p.terminal?.tail).toContain("tab-3 screen")
    expect(t.tabs).toEqual(["tab-3"])
    expect(calls).toEqual([])
  })

  it("--source history on a non-engine tab is a typed error, not a terminal read", async () => {
    await expectApiError(() => read(deps(null, noTerminal()), { source: "history", tab: "tab-3" }), "HISTORY_REQUIRED")
  })

  it("an engine tab with a pinned session reads that conversation, and the cursor stays on it", async () => {
    const calls: string[] = []
    const history = fakeHistory(["s-canonical"], { "s-canonical": [msg("one")], "s-tab2": [msg("two")] }, calls)
    const pinned: ReadOutputDeps["tabHistory"] = (tab) =>
      tab === "tab-2" ? { reader: history, sessionId: "s-tab2" } : null
    const d = deps(history, noTerminal(), pinned)
    const p = await read(d, { tab: "tab-2" })
    expect(p.source).toBe("history")
    expect(p.history?.sessionId).toBe("s-tab2")
    expect(texts(p)).toEqual(["two"])
    expect(calls).toEqual(["read:s-tab2"])

    await read(d, { tab: "tab-2", cursor: p.cursor ?? undefined })
    await expectApiError(() => read(d, { cursor: p.cursor ?? undefined }), "CURSOR_INVALID")
  })

  it("an engine tab without a pinned session falls back to its terminal, labeled", async () => {
    const t = fakeTerminal({ pid: 7, offset: 3, text: "codex screen\n" })
    const p = await read(
      deps(null, t.peek, () => "history_missing"),
      { tab: "tab-2" },
    )
    expect(p.source).toBe("terminal")
    expect(p.fallbackReason).toBe("history_missing")
    expect(t.tabs).toEqual(["tab-2"])
  })

  it("a pinned session with no messages yet shows the tab's terminal, labeled history_missing", async () => {
    const history = fakeHistory([], {})
    const pinned: ReadOutputDeps["tabHistory"] = () => ({ reader: history, sessionId: "s-fresh" })
    const t = fakeTerminal({ pid: 9, offset: 5, text: "Do you trust the files in this folder?\n" })
    const p = await read(deps(history, t.peek, pinned), { tab: "tab-2" })
    expect(p.source).toBe("terminal")
    expect(p.fallbackReason).toBe("history_missing")
    expect(p.terminal?.tail).toContain("Do you trust the files in this folder?")

    const strict = await read(deps(history, t.peek, pinned), { tab: "tab-2", source: "history" })
    expect(strict.source).toBe("history")
    expect(strict.history?.totalMessages).toBe(0)
  })

  it("the cursor pins the tab: same tab pages on, another tab or none is CURSOR_INVALID", async () => {
    const t1 = fakeTerminal({ pid: 42, offset: 100, text: "one\n" })
    const p1 = await read(deps(null, t1.peek), { tab: "tab-3" })
    expect(t1.tabs).toEqual(["tab-3"])

    const t2 = fakeTerminal({ pid: 42, offset: 160, text: "two\n" })
    const p2 = await read(deps(null, t2.peek), { cursor: p1.cursor ?? undefined, tab: "tab-3" })
    expect(t2.tabs).toEqual(["tab-3"])
    expect(t2.offsets).toEqual([100])
    expect(p2.terminal?.tab).toBe("tab-3")

    await expectApiError(
      () => read(deps(null, noTerminal()), { cursor: p1.cursor ?? undefined, tab: "tab-4" }),
      "CURSOR_INVALID",
    )
    await expectApiError(() => read(deps(null, noTerminal()), { cursor: p1.cursor ?? undefined }), "CURSOR_INVALID")
  })
})

describe("read-output terminal page size", () => {
  const screen = Array.from({ length: 150 }, (_, i) => `l${i}`).join("\n")

  it("defaults to the newest lines, and --limit widens it up to the cap", async () => {
    const t = fakeTerminal({ pid: 1, offset: 0, text: screen })
    const p = await read(deps(null, t.peek), { source: "terminal" })
    expect(p.terminal?.tail.length).toBe(DEFAULT_TAIL_LINES)
    expect(p.terminal?.tail.at(-1)).toBe("l149")
    expect(p.terminal?.truncated).toBe(true)
    expect(p.olderCursor).toBeNull()

    const wide = await read(deps(null, t.peek), { source: "terminal", limit: 1000 })
    expect(wide.terminal?.tail.length).toBe(150)
  })
})

describe("read-output terminal tail shaping", () => {
  it("strips ANSI, honors CR overwrites, and caps the line count", () => {
    const noisy = "\x1b[31mred\x1b[0m line\r\nprogress 1\rprogress 2\n\x1b]0;title\x07plain\n"
    const shaped = boundedTail(noisy)
    expect(shaped.tail).toContain("red line")
    expect(shaped.tail).toContain("progress 2")
    expect(shaped.tail).toContain("plain")
    expect(shaped.tail.join("\n")).not.toContain("\x1b")

    const many = Array.from({ length: TERMINAL_TAIL_LINES + 50 }, (_, i) => `l${i}`).join("\n")
    const capped = boundedTail(many)
    expect(capped.tail.length).toBe(TERMINAL_TAIL_LINES)
    expect(capped.truncated).toBe(true)
    expect(capped.tail[0]).toBe("l50")
  })

  it("a typed line that wrapped comes back whole when the terminal's width is known", () => {
    const typed = "$ run-the-long-comman \rd --flag\r\nok\r\n"
    expect(boundedTail(typed, 5, 21).tail).toEqual(["$ run-the-long-command --flag", "ok"])
  })

  it("a screen ending in blank rows still yields its last text lines", () => {
    const screen = ["❯ fix the build", "✻ Worked for 3s", ...Array.from({ length: 24 }, () => "   ")].join("\n")
    expect(boundedTail(screen, 2).tail).toEqual(["❯ fix the build", "✻ Worked for 3s"])
  })

  it("keeps the last line even when it alone exceeds the byte budget", () => {
    const huge = "x".repeat(TERMINAL_TAIL_BYTES + 5000)
    const shaped = boundedTail(huge)
    expect(shaped.tail).toEqual([huge])
    expect(shaped.truncated).toBe(false)
  })
})

describe("read-output in a directory several tasks share", () => {
  const calls: string[] = []
  const history = fakeHistory(
    ["s-mine", "s-sibling"],
    { "s-mine": [msg("mine")], "s-sibling": [msg("sibling")] },
    calls,
  )
  const shared = { sharesWorkspace: true as const }
  beforeEach(() => {
    calls.length = 0
  })

  async function readShared(d: ReadOutputDeps, over: { source?: "auto" | "history" } = {}) {
    return readTaskOutput({ taskId: "child", worktree: WORKTREE, source: over.source ?? "auto", ...shared }, d)
  }

  it("reads the task's own pinned conversation, not the directory's newest session", async () => {
    const d = { ...deps(history, noTerminal()), ownHistory: () => ({ reader: history, sessionId: "s-mine" }) }
    const page = await readShared(d)

    expect(page.history?.sessionId).toBe("s-mine")
    expect(texts(page)).toEqual(["mine"])
    expect(calls).not.toContain("list")
  })

  it("falls back to its own terminal when it has no pinned conversation, never the sibling's transcript", async () => {
    const term = fakeTerminal({ pid: 1, offset: 4, text: "own screen\n" })
    const d = { ...deps(history, term.peek), ownHistory: () => "history_missing" as const }
    const page = await readShared(d)

    expect(page.source).toBe("terminal")
    expect(page.fallbackReason).toBe("history_missing")
    expect(calls).toEqual([])
  })

  it("keeps the directory's-newest rule for a task that has the directory to itself", async () => {
    const page = await read(deps(history, noTerminal()))

    expect(page.history?.sessionId).toBe("s-sibling")
  })
})
