import {
  antigravityHistoryReader,
  antigravityTranscriptPath,
  parseAntigravityTranscript,
} from "@sma1lboy/rove-core/engine/adapters/antigravity-local/history.ts"
import { ASK_IN_WORDS } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { describe, expect, it } from "vitest"

const calls = (...tool_calls: object[]) => JSON.stringify({ type: "PLANNER_RESPONSE", created_at: "t", tool_calls })
const said = (content: string) => JSON.stringify({ type: "GENERIC", created_at: "t", content })
const encoded = (args: object) =>
  Object.fromEntries(Object.entries(args).map(([key, value]) => [key, JSON.stringify(value)]))
const blocks = (raw: string, isEncoded = true) =>
  parseAntigravityTranscript(raw, "s", isEncoded).flatMap((m) => m.blocks)

const RUN = { BypassSandbox: true, CommandLine: 'echo "a"\necho b', WaitMsBeforeAsync: 5000, toolSummary: "Say a" }

describe("Antigravity's tool calls", () => {
  it("decodes the JSON texts and names the arguments as Rove reads them", () => {
    const raw = calls(
      { name: "run_command", args: encoded(RUN) },
      { name: "read_file", args: encoded({ Path: "/w/a.ts", StartLine: 3, EndLine: 7 }) },
      { name: "edit_file", args: encoded({ Path: "/w/a.ts", Target: "old", Replacement: "new" }) },
      { name: "edit_file", args: encoded({ Path: "/w/a.ts", Edits: [{ Target: "x", Replacement: "y" }] }) },
      { name: "write_file", args: encoded({ Path: "/w/b.ts", Content: '{"a":1}', Overwrite: true }) },
    )
    expect(blocks(raw).map((b) => b.type === "tool_call" && [b.name, b.input])).toEqual([
      ["Bash", { description: "Say a", command: 'echo "a"\necho b' }],
      ["Read", { file_path: "/w/a.ts", offset: 3, limit: 5 }],
      ["Edit", { file_path: "/w/a.ts", old_string: "old", new_string: "new" }],
      ["Edit", { file_path: "/w/a.ts", old_string: "x", new_string: "y" }],
      ["Write", { file_path: "/w/b.ts", content: '{"a":1}' }],
    ])
  })

  it("keeps a cut value as written, and an unknown tool's arguments", () => {
    const cut = '"echo\\n<truncated 9 bytes>'
    const raw = calls(
      { name: "run_command", args: { CommandLine: cut } },
      { name: "new_tool", args: encoded({ Flag: true, Note: "look" }) },
    )
    expect(blocks(raw)).toMatchObject([{ input: { command: cut } }, { name: "new_tool", input: { Note: "look" } }])
  })

  it("reads the full transcript when agy wrote one, without decoding it again", async () => {
    const short = antigravityTranscriptPath("c")
    const files = new Map([
      [short, calls({ name: "write_file", args: encoded({ Path: "p", Content: "cut" }) })],
      [
        short.replace(/\.jsonl$/, "_full.jsonl"),
        calls({ name: "write_file", args: { Path: "p", Content: '"quoted"' } }),
      ],
    ])
    const read = (from: Map<string, string>) => antigravityHistoryReader(async (file) => from.get(file) ?? "")
    const content = async (from: Map<string, string>) => (await read(from).readHistory("c"))[0]?.blocks[0]
    expect(await content(files)).toMatchObject({ input: { content: '"quoted"' } })
    expect(await content(new Map([...files].slice(0, 1)))).toMatchObject({ input: { content: "cut" } })
  })

  it("writes an answered question the way Rove reads answers", () => {
    const raw = [
      calls({ name: "ask_question", args: encoded({ questions: [{ question: "Tea?", options: ["Yes"] }] }) }),
      said("Created At: now\nA1: Yes"),
    ].join("\n")
    expect(blocks(raw).at(-1)).toMatchObject({ type: "tool_result", output: 'Created At: now\n"Tea?"="Yes"' })
  })

  const asking = (...questions: string[]) =>
    calls({
      name: "ask_question",
      args: encoded({ questions: questions.map((question) => ({ question, options: ["Yes"] })) }),
    })
  const when = "Created At: 2026-12-31T22:35:56-08:00\nCompleted At: 2026-12-31T22:47:16-08:00\nDuration: 11m21s\n"

  it("an answer in the owner's own words is their message, sent when they sent it", () => {
    const typed = '<rove-message id="q5z"/>\nno idea\nyou decide'
    for (const answer of [typed, `${ASK_IN_WORDS}\n\n${typed}`]) {
      const messages = parseAntigravityTranscript([asking("Tea?"), said(`${when}A1: ${answer}`)].join("\n"), "s")
      expect(messages.slice(1)).toMatchObject([
        { role: "user", blocks: [{ type: "tool_result", output: `${when}${ASK_IN_WORDS}` }] },
        {
          role: "user",
          timestamp: "2027-01-01T06:47:16Z",
          tag: "q5z",
          blocks: [{ type: "text", text: "no idea\nyou decide" }],
        },
      ])
    }
  })

  it("agy writes one answer under every question of a call; each question gets its own", () => {
    const answer = '"Tea?"="Yes"\n"Milk?"="No"'
    const raw = [asking("Tea?", "Milk?"), said(`${when}A1: ${answer}\nA2: ${answer}`)].join("\n")
    expect(blocks(raw).at(-1)).toMatchObject({ type: "tool_result", output: when + answer })
  })
})
