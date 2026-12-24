import { describe, expect, it, mock } from "bun:test"
import type { ContextPayload } from "@sma1lboy/rove-api/cli/api/tabs/context-view.ts"
import { ApiError } from "@sma1lboy/rove-api/cli/api/verbs/types.ts"
import { type RoveOps, handleCommand } from "../src/commands.ts"
import { BUBBLE_CHARS, MAX_BUBBLES, toBubbles } from "../src/format.ts"

type Row = ContextPayload["tasks"][number]

function row(id: string, group: Row["group"], extra: Partial<Row> = {}): Row {
  return { taskId: id, title: `task ${id.slice(-3)}`, branch: "b", group, rank: 0, activity: null, ...extra }
}

function payload(tasks: Row[]): ContextPayload {
  return { repo: "*", at: "", tasks, attention: [], gates: [], notes: [] }
}

function fakeOps(overrides: Partial<RoveOps> = {}): RoveOps {
  return {
    status: mock(async () => payload([])),
    tasks: async () => [
      { id: "01AAAAAAAAAAAAAAAAAAABC123", title: "Fix login", repo: "/r/app" },
      { id: "01AAAAAAAAAAAAAAAAAAXBC123", title: "Add retry", repo: "/r/app" },
      { id: "01AAAAAAAAAAAAAAAAAAQQQ999", title: "Docs", repo: "/r/site" },
    ],
    repos: async () => ["/r/app", "/r/site", "/other/app2"],
    send: mock(async () => ({ tab: "tab-1", started: false })),
    gates: async () => [],
    answerGate: mock(async () => ({ delivered: true })),
    clearReport: mock(async () => {}),
    notifyingRoutineRuns: async () => [],
    botSession: async () => null,
    notify: async () => {},
    taskRunning: async () => false,
    ...overrides,
  }
}

describe("status", () => {
  it("leads with what needs a person, then lists those rows by short id", async () => {
    const ops = fakeOps({
      status: async () =>
        payload([
          row("01XXXXXXXXXXXXXXXXXXAAA111", "waiting-on-you", {
            activity: { state: "permission_needed", forMs: 1 },
          }),
          row("01XXXXXXXXXXXXXXXXXXBBB222", "landing", { pr: 42, checkState: "passing" }),
          row("01XXXXXXXXXXXXXXXXXXCCC333", "working"),
          row("01XXXXXXXXXXXXXXXXXXDDD444", "idle"),
        ]),
    })
    const reply = await handleCommand("status", ops)
    const lines = reply.split("\n")
    expect(lines[0]).toBe("1 need you · 1 ready to merge · 1 running · 1 quiet")
    expect(reply).toContain("• AAA111 task 111 — permission needed")
    expect(reply).toContain("• BBB222 task 222 — PR#42 · CI passing")
    expect(reply).not.toContain("DDD444")
  })

  it("says plainly when nothing needs you", async () => {
    const ops = fakeOps({ status: async () => payload([row("01XXXXXXXXXXXXXXXXXXCCC333", "working")]) })
    expect((await handleCommand("s", ops)).split("\n")[0]).toBe("Nothing needs you. 1 running")
  })

  it("scopes to a repo named by its directory, and lists known repos for a typo", async () => {
    const ops = fakeOps()
    await handleCommand("status site", ops)
    expect(ops.status).toHaveBeenCalledWith("/r/site")
    expect(await handleCommand("status nope", ops)).toBe('No repo "nope". Known: app, app2, site')
  })
})

describe("toBubbles", () => {
  it("keeps short text whole and preserves blank lines", () => {
    expect(toBubbles("a\n\nb")).toEqual(["a\n\nb"])
  })

  it("sends a rove:// link as its title, since WeChat cannot open it, and leaves web links alone", () => {
    expect(
      toBubbles("see [fix tests](rove://session/01M9935G6PWNHRHG6EZ9WB3AZW) and [#1](https://github.com/o/r/pull/1)"),
    ).toEqual(["see fix tests and [#1](https://github.com/o/r/pull/1)"])
  })

  it("splits on line boundaries and cuts past the bubble cap with a count", () => {
    const line = "x".repeat(1000)
    const bubbles = toBubbles(Array.from({ length: 8 }, () => line).join("\n"))
    expect(bubbles).toHaveLength(MAX_BUBBLES)
    expect(bubbles.every((b) => b.length <= BUBBLE_CHARS)).toBe(true)
    expect(bubbles[MAX_BUBBLES - 1]).toMatch(/…\(cut, 5 more lines\)$/)
  })

  it("hard-wraps a single line longer than a bubble", () => {
    expect(toBubbles("y".repeat(BUBBLE_CHARS + 5)).map((b) => b.length)).toEqual([BUBBLE_CHARS, 5])
  })
})

describe("gates and answer", () => {
  const GATE = {
    id: "g-12",
    taskId: "01AAAAAAAAAAAAAAAAAAABC123",
    tabId: null,
    question: "Which approach?",
    options: [
      { key: "a", label: "Rewrite", detail: "2 days" },
      { key: "b", label: "Patch" },
    ],
    recommended: "b",
    status: "open" as const,
    createdAt: "2026-10-12T00:00:00.000Z",
  }
  const FREE = { ...GATE, id: "g-13", options: [], recommended: undefined, question: "What name?" }
  const withGates = (ops: Partial<RoveOps> = {}) => fakeOps({ gates: async () => [GATE, FREE], ...ops })

  it("lists open decisions with their option keys and the recommended one", async () => {
    const reply = await handleCommand("gates", withGates())
    expect(reply).toContain("2 open decisions:")
    expect(reply).toContain("g-12 ABC123 Fix login\nWhich approach?\n  a — Rewrite (2 days)\n  b (recommended) — Patch")
    expect(reply).toContain("g-13 ABC123 Fix login\nWhat name?\n  free text only")
    expect(reply).toContain("Usage: answer g-12 <key> [note]")
  })

  it("says so when nothing is open", async () => {
    expect(await handleCommand("gates", fakeOps())).toBe("No open decisions.")
  })

  it("answer <gate> <key> <note> sends the option and the note", async () => {
    const ops = withGates()
    const reply = await handleCommand("answer g-12 b ship it after lunch", ops)
    expect(ops.answerGate).toHaveBeenCalledWith("g-12", { option: "b", text: "ship it after lunch" })
    expect(reply).toBe("Answered g-12 with b (Patch). Sent to the agent.")
  })

  it("an option alone is an answer; keys match case-insensitively and a bare number names the gate", async () => {
    const ops = withGates({ answerGate: mock(async () => ({ delivered: false })) })
    const reply = await handleCommand("answer 12 A", ops)
    expect(ops.answerGate).toHaveBeenCalledWith("g-12", { option: "a" })
    expect(reply).toContain("Answered g-12 with a (Rewrite).")
    expect(reply).toContain("not running")
  })

  it("a key that is not an option is refused with the valid ones, and nothing is sent", async () => {
    const ops = withGates()
    const reply = await handleCommand("answer g-12 c do it", ops)
    expect(reply).toBe('"c" is not an option of g-12. Options: a, b (or "answer g-12 - <text>").')
    expect(ops.answerGate).not.toHaveBeenCalled()
  })

  it("free text on a gate with options needs the explicit `-`", async () => {
    const ops = withGates()
    await handleCommand("answer g-12 - neither, split it in two", ops)
    expect(ops.answerGate).toHaveBeenCalledWith("g-12", { text: "neither, split it in two" })
    expect(await handleCommand("answer g-12 -", ops)).toBe("Usage: answer g-12 - <text>")
  })

  it("a gate with no options takes everything after the id as the text", async () => {
    const ops = withGates()
    const reply = await handleCommand("answer g-13 call it Nightly Loop", ops)
    expect(ops.answerGate).toHaveBeenCalledWith("g-13", { text: "call it Nightly Loop" })
    expect(reply).toBe("Answered g-13 with your text. Sent to the agent.")
  })

  it("a gate with no options accepts the `-` free-text marker without sending it", async () => {
    const ops = withGates()
    await handleCommand("answer g-13 - call it Nightly Loop", ops)
    expect(ops.answerGate).toHaveBeenCalledWith("g-13", { text: "call it Nightly Loop" })
    expect(await handleCommand("answer g-13 -", ops)).toBe("Usage: answer g-13 - <text>")
  })

  it("an unknown or closed gate and a missing answer are replies, not sends", async () => {
    const ops = withGates()
    expect(await handleCommand("answer g-99 a", ops)).toBe('No open decision "g-99". Send "gates" for the list.')
    expect(await handleCommand("answer nope a", ops)).toBe('No open decision "nope". Send "gates" for the list.')
    expect(await handleCommand("answer g-12", ops)).toBe("Usage: answer g-12 <key> [note]")
    expect(ops.answerGate).not.toHaveBeenCalled()
  })

  it("a daemon refusal comes back as the reply", async () => {
    const ops = withGates({
      answerGate: async () => {
        throw new Error("GATE_NOT_OPEN: g-12 is already answered")
      },
    })
    expect(await handleCommand("answer g-12 a", ops)).toBe("Failed: GATE_NOT_OPEN: g-12 is already answered")
  })
})

describe("clear", () => {
  it("dismisses the named delivery's flag", async () => {
    const clearReport = mock(async () => {})
    const reply = await handleCommand("clear D-41", fakeOps({ clearReport }))
    expect(clearReport).toHaveBeenCalledWith("d-41")
    expect(reply).toContain("d-41")
  })

  it("refuses a malformed id without calling the daemon", async () => {
    const clearReport = mock(async () => {})
    expect(await handleCommand("clear nonsense", fakeOps({ clearReport }))).toContain("Usage: clear d-N")
    expect(clearReport).not.toHaveBeenCalled()
  })

  it("an unknown delivery comes back as the reply", async () => {
    const ops = fakeOps({
      clearReport: async () => {
        throw new ApiError("no delivery d-9", "DELIVERY_NOT_FOUND")
      },
    })
    expect(await handleCommand("clear d-9", ops)).toContain("DELIVERY_NOT_FOUND")
  })
})
