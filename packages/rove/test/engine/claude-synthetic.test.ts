import { parseSessionRaw } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history-parse.ts"
import {
  type HistoryDeps,
  parseJsonl,
  readHistory,
} from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history.ts"
import { isSyntheticClaudeRecord } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/synthetic.ts"
import { describe, expect, it } from "vitest"

describe("isSyntheticClaudeRecord", () => {
  it("flags isMeta and isCompactSummary records", () => {
    expect(isSyntheticClaudeRecord({ isMeta: true })).toBe(true)
    expect(isSyntheticClaudeRecord({ isCompactSummary: true })).toBe(true)
  })
})

describe("parseJsonl ignores API request snapshots", () => {
  it("reads the typed prompt once, not again from the request blob that repeats it", () => {
    const raw = [
      JSON.stringify({ type: "user", message: { role: "user", content: "add a --json flag" } }),
      JSON.stringify({
        type: "api-request-blob",
        message: {
          role: "user",
          content: [
            { type: "text", text: "<system-reminder>context</system-reminder>" },
            { type: "text", text: "add a --json flag" },
          ],
        },
      }),
      JSON.stringify({
        type: "api-request-blob",
        message: { role: "system", content: [{ type: "text", text: "hook output" }] },
      }),
      JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "done" }] } }),
    ].join("\n")
    expect(parseJsonl(raw, "s1").map((m) => m.role)).toEqual(["user", "assistant"])
  })
})

describe("parseJsonl drops synthetic first rows", () => {
  it("skips the caveat + command breadcrumb so the real prompt is first", () => {
    const raw = [
      JSON.stringify({
        type: "user",
        isMeta: true,
        message: { role: "user", content: "<local-command-caveat>Caveat: …</local-command-caveat>" },
      }),
      JSON.stringify({
        type: "user",
        message: {
          role: "user",
          content: "<command-name>/model</command-name><command-message>model</command-message>",
        },
      }),
      JSON.stringify({ type: "user", message: { role: "user", content: "actually fix the parser" } }),
    ].join("\n")
    const messages = parseJsonl(raw, "s1")
    expect(messages).toHaveLength(1)
    expect(messages[0].blocks).toEqual([{ type: "text", text: "actually fix the parser" }])
  })

  it("keeps a normal first user prompt untouched", () => {
    const raw = JSON.stringify({ type: "user", message: { role: "user", content: "hello world" } })
    expect(parseJsonl(raw, "s1")[0]?.blocks).toEqual([{ type: "text", text: "hello world" }])
  })

  it("drops wholly injected <system-reminder> text, keeping what the user typed beside it", () => {
    const reminder = { type: "text", text: "<system-reminder>\nContents of CLAUDE.md …\n</system-reminder>" }
    const raw = [
      JSON.stringify({ type: "user", message: { role: "user", content: [reminder] } }),
      JSON.stringify({
        type: "user",
        message: { role: "user", content: [reminder, { type: "text", text: "fix it" }] },
      }),
      JSON.stringify({ type: "assistant", message: { role: "assistant", content: [reminder] } }),
    ].join("\n")
    const messages = parseJsonl(raw, "s1")
    expect(messages.map((m) => [m.role, m.blocks])).toEqual([
      ["user", [{ type: "text", text: "fix it" }]],
      ["assistant", [reminder]],
    ])
  })
})

describe("readHistory drops Claude's prompt-suggestion side request", () => {
  const rec = (o: Record<string, unknown>) =>
    JSON.stringify({ isSidechain: false, sessionId: "side", promptSource: "sdk", ...o })
  const prompt = rec({
    type: "user",
    uuid: "u1",
    parentUuid: null,
    timestamp: "2026-11-28T07:16:29.890Z",
    message: { role: "user", content: [{ type: "text", text: "Write an essay about rivers." }] },
  })
  const answer = rec({
    type: "assistant",
    uuid: "a1",
    parentUuid: "u1",
    timestamp: "2026-11-28T07:16:46.206Z",
    message: { role: "assistant", content: [{ type: "text", text: "Every river is in two places at once." }] },
  })
  const suggestion = rec({
    type: "user",
    uuid: "s1",
    parentUuid: "a1",
    timestamp: "2026-11-28T07:16:46.332Z",
    message: {
      role: "user",
      content: [
        {
          type: "text",
          text: "[SUGGESTION MODE: Suggest what the user might naturally type next into Claude Code.]\n\nFIRST: ...",
        },
      ],
    },
  })
  const suggested = rec({
    type: "assistant",
    uuid: "s2",
    parentUuid: "s1",
    timestamp: "2026-11-28T07:16:48.239Z",
    message: { role: "assistant", content: [{ type: "text", text: "Make it shorter, around 300 words" }] },
  })
  const next = rec({
    type: "user",
    uuid: "u2",
    parentUuid: "a1",
    timestamp: "2026-11-28T07:17:44.027Z",
    message: { role: "user", content: [{ type: "text", text: "Now one about mountains." }] },
  })

  it("keeps only the real turns, even when the reply lands in a later read", async () => {
    let raw = `${prompt}\n${answer}\n${suggestion}\n`
    const deps: HistoryDeps = {
      projectsDir: () => "/fake-side",
      readdir: async () => ["proj"],
      readFile: async () => raw,
      pathExists: async () => true,
    }
    const texts = async () =>
      (await readHistory("side", deps)).map((m) => m.blocks.map((b) => (b.type === "text" ? b.text : "")).join(""))
    expect(await texts()).toEqual(["Write an essay about rivers.", "Every river is in two places at once."])
    raw += `${suggested}\n${next}\n`
    expect(await texts()).toEqual([
      "Write an essay about rivers.",
      "Every river is in two places at once.",
      "Now one about mountains.",
    ])
  })
})

describe("parseJsonl keeps a pasted image", () => {
  it("joins the image-source meta row to the user message before it as image blocks", () => {
    const raw = [
      JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text: "[Image #1] look" }] } }),
      JSON.stringify({
        type: "user",
        isMeta: true,
        message: { role: "user", content: [{ type: "text", text: "[Image: source: /h/.rove/attachments/a.png]" }] },
      }),
    ].join("\n")
    expect(parseJsonl(raw, "s").map((m) => m.blocks)).toEqual([
      [
        { type: "text", text: "[Image #1] look" },
        { type: "image", path: "/h/.rove/attachments/a.png" },
      ],
    ])
  })
})

describe("parseJsonl reads a message sent while a turn was running", () => {
  it("shows it as the user's message where the agent read it", () => {
    const raw = [
      JSON.stringify({
        type: "user",
        timestamp: "2026-12-07T21:30:00.000Z",
        message: { role: "user", content: "start" },
      }),
      JSON.stringify({ type: "queue-operation", operation: "enqueue", content: "one more thing" }),
      JSON.stringify({
        type: "attachment",
        timestamp: "2026-12-07T21:34:10.000Z",
        attachment: { type: "queued_command", prompt: "one more thing", timestamp: "2026-12-07T21:34:04.000Z" },
      }),
      JSON.stringify({ type: "attachment", attachment: { type: "todo_reminder" } }),
      JSON.stringify({
        type: "assistant",
        timestamp: "2026-12-07T21:35:00.000Z",
        message: { role: "assistant", content: [{ type: "text", text: "both done" }] },
      }),
    ].join("\n")
    const messages = parseJsonl(raw, "s1")
    expect(messages.map((m) => m.role)).toEqual(["user", "user", "assistant"])
    expect(messages[1]).toMatchObject({ timestamp: "2026-12-07T21:34:10.000Z", blocks: [{ text: "one more thing" }] })
  })

  it("keeps a message sent mid-turn after what the agent wrote before reading it, so a live reader's positions never shift", () => {
    const line = (type: string, timestamp: string, more: Record<string, unknown>) =>
      JSON.stringify({ type, timestamp, ...more })
    const raw = [
      line("user", "2026-12-07T22:19:35.000Z", { message: { role: "user", content: "start" } }),
      line("assistant", "2026-12-07T22:19:50.000Z", {
        message: { role: "assistant", content: [{ type: "text", text: "still on the first one" }] },
      }),
      line("attachment", "2026-12-07T22:19:43.000Z", {
        attachment: { type: "queued_command", prompt: "one more thing" },
      }),
    ].join("\n")
    const lines = raw.split("\n")
    const texts = (r: string) =>
      parseSessionRaw("/t/mid-turn.jsonl", r, "s1").map((m) => (m.blocks[0] as { text: string }).text)
    expect(texts(`${lines.slice(0, 2).join("\n")}\n`)).toEqual(["start", "still on the first one"])
    expect(texts(`${raw}\n`)).toEqual(["start", "still on the first one", "one more thing"])
  })
})

describe("parseJsonl shows a pasted message as what was sent", () => {
  it("drops the paste tags Claude Code wraps a multi-line paste in, typed or queued", () => {
    const body = "[ROVE PEER] from task A\n\nline one\nline two"
    const wrapped = `<pasted_content id="ebcd">\n${body}\n</pasted_content id="ebcd">`
    const raw = [
      JSON.stringify({ type: "user", timestamp: "2026-12-08T00:00:00Z", message: { role: "user", content: wrapped } }),
      JSON.stringify({
        type: "attachment",
        timestamp: "2026-12-08T00:00:01Z",
        attachment: { type: "queued_command", prompt: `note:\n${wrapped}` },
      }),
    ].join("\n")
    const texts = parseJsonl(raw, "s").map((m) => m.blocks.map((b) => ("text" in b ? b.text : "")).join(""))
    expect(texts).toEqual([body, `note:\n${body}`])
  })
})

describe("parseJsonl keeps an API error apart from what the assistant said", () => {
  it("reads the engine's own error line as a system message", () => {
    const text = "There's an issue with the selected model (nope). It may not exist or you may not have access to it."
    const raw = [
      JSON.stringify({ type: "user", message: { role: "user", content: "What is the capital of France?" } }),
      JSON.stringify({
        type: "assistant",
        isApiErrorMessage: true,
        error: "invalid_request",
        message: { role: "assistant", model: "<synthetic>", content: [{ type: "text", text }] },
      }),
    ].join("\n")
    const messages = parseJsonl(raw, "s1")
    expect(messages.map((m) => m.role)).toEqual(["user", "system"])
    expect(messages[1]?.blocks).toEqual([{ type: "text", text }])
  })
})

describe("parseJsonl marks a turn Claude started on its own schedule", () => {
  it("flags the first reply after a scheduled wake-up, which is itself dropped, and nothing after an owner prompt", () => {
    const line = (o: object) => JSON.stringify(o)
    const reply = (text: string) =>
      line({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text }] } })
    const raw = [
      line({
        type: "user",
        isMeta: true,
        turnOrigin: "scheduled",
        message: { role: "user", content: "[self-reminder] look" },
      }),
      reply("[quiet]"),
      line({ type: "user", message: { role: "user", content: "hi" } }),
      reply("hello"),
    ].join("\n")
    expect(parseJsonl(raw, "s1").map((m) => [m.role, m.scheduled ?? false])).toEqual([
      ["assistant", true],
      ["user", false],
      ["assistant", false],
    ])
  })
})
