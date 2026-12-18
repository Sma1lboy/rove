import { saysQuiet } from "@sma1lboy/rove-core/bots/quiet.ts"
import { parseAntigravityTranscript } from "@sma1lboy/rove-core/engine/antigravity-local/history.ts"
import { parseJsonl as parseClaude } from "@sma1lboy/rove-core/engine/claude-code-local/history-parse.ts"
import { parseJsonl as parseCodex } from "@sma1lboy/rove-core/engine/codex-local/history-parse.ts"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import { describe, expect, it } from "vitest"
import { EMPTY, type RawMessage, addPage, visibleEntries } from "../../../rove-web/src/transcript/transcript-data.ts"

const jsonl = (rows: object[]) => rows.map((row) => JSON.stringify(row)).join("\n")
const shown = (messages: readonly Message[]) =>
  visibleEntries(addPage(EMPTY, messages as RawMessage[], 0)).map((e) => e.text || e.tools.map((t) => t.name).join())
const CHECKIN = "[check-in] Nobody wrote this and the owner does not see it."

describe("a turn the owner did not start and the bot ended quiet leaves nothing in its chat", () => {
  it("Codex: a check-in that narrates first, and a goal wake-up", () => {
    const at = (s: number) => `2026-12-11T22:00:${String(s).padStart(2, "0")}.000Z`
    const started = (s: number, trigger: string | null) => ({
      timestamp: at(s),
      type: "event_msg",
      payload: { type: "task_started", turn_attribution: { turn_trigger: trigger } },
    })
    const say = (s: number, role: string, text: string, phase?: string) => ({
      timestamp: at(s),
      type: "response_item",
      payload: { type: "message", role, content: [{ type: "output_text", text }], ...(phase && { phase }) },
    })
    const run = (s: number, id: string) => [
      {
        timestamp: at(s),
        type: "response_item",
        payload: { type: "custom_tool_call", call_id: id, name: "exec", input: "ls" },
      },
      {
        timestamp: at(s),
        type: "response_item",
        payload: { type: "custom_tool_call_output", call_id: id, output: "ok" },
      },
    ]
    const goal =
      '<codex_internal_context source="goal">\nContinue working toward the active thread goal.\n</codex_internal_context>'
    const raw = jsonl([
      started(1, null),
      say(2, "user", "hi"),
      say(3, "assistant", "hello", "final_answer"),
      started(10, null),
      say(11, "user", CHECKIN),
      say(12, "assistant", "I’ll use the Rove skill to look for anything that needs your attention.", "commentary"),
      ...run(13, "c1"),
      say(14, "assistant", "[quiet]", "final_answer"),
      started(20, "goal"),
      say(21, "user", goal),
      say(22, "assistant", "我会核对 tinybox 上的训练进程。", "commentary"),
      ...run(23, "c2"),
      say(24, "assistant", "[quiet]", "final_answer"),
    ])
    expect(shown(parseCodex(raw, "s"))).toEqual(["hi", "hello"])
  })

  it("Antigravity: a check-in, and a turn it ran on its own after a system message", () => {
    const step = (type: string, content: string, tools?: string[]) => ({
      type,
      created_at: "2026-12-07T07:08:12Z",
      content,
      ...(tools && { tool_calls: tools.map((name) => ({ name, args: {} })) }),
    })
    const raw = jsonl([
      step("USER_INPUT", "<USER_REQUEST>\nhi\n</USER_REQUEST>"),
      step("PLANNER_RESPONSE", "hello"),
      step("USER_INPUT", `<USER_REQUEST>\n${CHECKIN}\n</USER_REQUEST>`),
      step("PLANNER_RESPONSE", "", ["run_command"]),
      step("GENERIC", "ok"),
      step("PLANNER_RESPONSE", "[quiet]"),
      step("SYSTEM_MESSAGE", "<SYSTEM_MESSAGE>\n[Message] sender=system priority=MESSAGE_PRIORITY\n</SYSTEM_MESSAGE>"),
      step("PLANNER_RESPONSE", "Checking the finished command.", ["run_command"]),
      step("GENERIC", "ok"),
      step("PLANNER_RESPONSE", "done\n\n[quiet]"),
    ])
    expect(shown(parseAntigravityTranscript(raw, "s"))).toEqual(["hi", "hello"])
  })

  it("Claude: a background task finishing, and a Rove routine or peer message", () => {
    const user = (content: string, extra = {}) => ({ type: "user", message: { role: "user", content }, ...extra })
    const reply = (text: string) => ({
      type: "assistant",
      message: { role: "assistant", content: [{ type: "text", text }] },
    })
    const raw = jsonl([
      user("hi"),
      reply("hello"),
      user("<task-notification>\n<task-id>b1</task-id>\n<status>completed</status>\n</task-notification>", {
        turnOrigin: "task_notification",
      }),
      reply("Let me read the output."),
      reply("Nothing new.\n\n[quiet]"),
      user('[ROVE ROUTINE] "digest" run #3 — when done, report with: rove api report\n\nRead the news.'),
      reply("[quiet]"),
      user("[ROVE PEER] from task 01X (skill)\n\nmerged"),
      reply("[quiet]"),
      user("[ROVE PEER] from task 01X (skill)\n\nred again"),
      reply("PR #3700 went red, I sent it back"),
    ])
    expect(shown(parseClaude(raw, "s"))).toEqual(["hi", "hello", "red again", "PR #3700 went red, I sent it back"])
  })
})

describe("saysQuiet reads the quiet mark the way bots actually write it", () => {
  it.each([
    ["[quiet]", true],
    ["  [quiet]  \n", true],
    ["done\n\n[quiet]", true],
    ["[quiet] but the build is red", false],
    ["nothing will arrive for me to answer with `[quiet]`.", false],
    ["按规矩回了一个“[quiet]”，界面上就看不到", false],
    ["[quiet]er", false],
    ["", false],
  ])("%j → %s", (text, want) => expect(saysQuiet(text)).toBe(want))
})
