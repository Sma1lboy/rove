import { expect, test } from "bun:test"
import { EMPTY, type RawMessage, addPage, visibleEntries } from "../src/transcript/transcript-data.ts"

const parser = async (name: string) =>
  (await import(`@sma1lboy/rove-core/engine/adapters/${name}/history-parse.ts` as string)).parseJsonl
const claude = await parser("claude-code-local")
const codex = await parser("codex-local")
const { botSaidOf, heldBack } = await import("rove-bridge/bot-lines" as string)

const MID = "Load is 43, checking who."
const PEER = "[ROVE PEER] from task 01X (skill)\n\nplease look"
const ROUTINE = '[ROVE ROUTINE] "load" run #3 — when done, report\n\nCheck the load.'
const CHECKIN = "[check-in] Nobody wrote this."
type Step = ["asks" | "says" | "runs" | "goal" | "wakes", string]
const TURNS: Step[][] = [
  [
    ["asks", "hi"],
    ["says", "Hello"],
  ],
  [
    ["asks", PEER],
    ["says", MID],
    ["runs", "a"],
    ["says", "[quiet]"],
  ],
  [
    ["asks", ROUTINE],
    ["runs", "b"],
    ["says", "A stuck build."],
  ],
  [
    ["asks", CHECKIN],
    ["says", "Looking around."],
    ["runs", "c"],
    ["says", "[quiet]"],
  ],
  [
    ["goal", ""],
    ["says", "Next step of the goal."],
    ["runs", "d"],
    ["says", "[quiet]"],
  ],
  [
    ["wakes", "done"],
    ["says", "That finished."],
    ["runs", "e"],
    ["says", "[quiet]"],
  ],
  [
    ["asks", "why slow?"],
    ["says", "One moment."],
    ["runs", "f"],
    ["says", "[quiet]"],
  ],
  [
    ["asks", PEER],
    ["runs", "g"],
    ["says", "PR 7 is red.\n\n[quiet]"],
  ],
]
const timestamp = "2026-12-26T10:00:00Z"
const line = (row: object) => JSON.stringify({ timestamp, ...row })

const claudeRows = ([kind, text]: Step): string[] => {
  const user = (content: unknown, more = {}) =>
    line({ type: "user", uuid: "u", message: { role: "user", content }, ...more })
  const bot = (content: unknown) => line({ type: "assistant", message: { role: "assistant", content } })
  if (kind === "asks") return [user(text)]
  if (kind === "says") return [bot([{ type: "text", text }])]
  if (kind === "goal") return [user("go on", { turnOrigin: "scheduled", isMeta: true })]
  if (kind === "wakes")
    return [
      user(`<task-notification>\n<status>${text}</status>\n</task-notification>`, { turnOrigin: "task_notification" }),
    ]
  return [
    bot([{ type: "tool_use", id: text, name: "Bash", input: { command: "uptime" } }]),
    user([{ type: "tool_result", tool_use_id: text, content: "ok" }]),
  ]
}

const codexRows = ([kind, text]: Step): string[] => {
  const item = (payload: object) => line({ type: "response_item", payload })
  const said = (role: string, type: string) => item({ type: "message", role, content: [{ type, text }] })
  if (kind === "asks") return [said("user", "input_text")]
  if (kind === "says") return [said("assistant", "output_text")]
  if (kind !== "runs")
    return [line({ type: "event_msg", payload: { type: "task_started", turn_attribution: { turn_trigger: "goal" } } })]
  return [
    item({ type: "function_call", call_id: text, name: "exec_command", arguments: '{"cmd":"uptime"}' }),
    item({ type: "function_call_output", call_id: text, output: "ok" }),
  ]
}

test.each([
  ["Claude Code", claude, claudeRows],
  ["Codex", codex, codexRows],
] as const)("a bot's line is always something its chat shows, at every point of a %s record", (_, parse, write) => {
  const rows = TURNS.flat().flatMap(write)
  const seen = new Set<string | undefined>()
  for (let end = 1; end <= rows.length; end++) {
    const messages = parse(rows.slice(0, end).join("\n"), "s") as RawMessage[]
    const chat = visibleEntries(addPage(EMPTY, messages, 0)).map((entry) => entry.text.replace(/\s+/g, " "))
    for (let start = 0; start < messages.length; start++) {
      const window = messages.slice(start)
      for (const going of [false, true]) {
        const { text } = botSaidOf(window, heldBack(window, { going, more: start > 0 }))
        if (text !== undefined) expect(chat).toContain(text)
        if (start === 0 && going) seen.add(text)
      }
    }
  }
  expect(seen).toContain("Hello")
  expect(seen).toContain("A stuck build.")
  expect(seen).toContain("One moment.")
  expect(seen).not.toContain(MID)
  expect(botSaidOf(parse(rows.join("\n"), "s")).text).toBe("PR 7 is red.")
})
