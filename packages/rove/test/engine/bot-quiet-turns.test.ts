import { parseAntigravityTranscript } from "@sma1lboy/rove-core/engine/adapters/antigravity-local/history.ts"
import { parseJsonl as parseClaude } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history-parse.ts"
import { parseJsonl as parseCodex } from "@sma1lboy/rove-core/engine/adapters/codex-local/history-parse.ts"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import { describe, expect, it } from "vitest"

const jsonl = (rows: object[]) => rows.map((row) => JSON.stringify(row)).join("\n")
const opened = (messages: readonly Message[]) =>
  messages.map((m) => [m.role, m.blocks.map((b) => ("text" in b ? b.text : b.type)).join(), m.scheduled ?? false])

describe("each engine marks the first message of a turn it started on its own", () => {
  it("Codex: a goal turn, whose internal prompt is dropped", () => {
    const started = (trigger: string | null) => ({
      timestamp: "2026-12-11T22:00:00.000Z",
      type: "event_msg",
      payload: { type: "task_started", turn_attribution: { turn_trigger: trigger } },
    })
    const say = (role: string, text: string) => ({
      timestamp: "2026-12-11T22:00:00.000Z",
      type: "response_item",
      payload: { type: "message", role, content: [{ type: "output_text", text }] },
    })
    const goal =
      '<codex_internal_context source="goal">\nContinue working toward the active thread goal.\n</codex_internal_context>'
    const raw = jsonl([
      started(null),
      say("user", "hi"),
      say("assistant", "hello"),
      started("goal"),
      say("user", goal),
      say("assistant", "Checking the training run."),
      say("assistant", "[quiet]"),
    ])
    expect(opened(parseCodex(raw, "s"))).toEqual([
      ["user", "hi", false],
      ["assistant", "hello", false],
      ["assistant", "Checking the training run.", true],
      ["assistant", "[quiet]", false],
    ])
  })

  it("Antigravity: a system message after its turn ended, not one in the middle of a turn", () => {
    const step = (type: string, content: string, tools?: string[]) => ({
      type,
      created_at: "2026-12-07T07:08:12Z",
      content,
      ...(tools && { tool_calls: tools.map((name) => ({ name, args: {} })) }),
    })
    const raw = jsonl([
      step("USER_INPUT", "<USER_REQUEST>\nhi\n</USER_REQUEST>"),
      step("PLANNER_RESPONSE", "", ["run_command"]),
      step("SYSTEM_MESSAGE", "<SYSTEM_MESSAGE>\nReminder: work efficiently.\n</SYSTEM_MESSAGE>"),
      step("GENERIC", "ok"),
      step("PLANNER_RESPONSE", "hello"),
      step("SYSTEM_MESSAGE", "<SYSTEM_MESSAGE>\n[Message] sender=system\n</SYSTEM_MESSAGE>"),
      step("PLANNER_RESPONSE", "Checking the finished command."),
    ])
    expect(opened(parseAntigravityTranscript(raw, "s"))).toEqual([
      ["user", "hi", false],
      ["assistant", "tool_call", false],
      ["user", "tool_result", false],
      ["assistant", "hello", false],
      ["assistant", "Checking the finished command.", true],
    ])
  })

  it("Claude: a background task finishing", () => {
    const raw = jsonl([
      { type: "user", message: { role: "user", content: "hi" } },
      { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "hello" }] } },
      {
        type: "user",
        turnOrigin: "task_notification",
        message: { role: "user", content: "<task-notification>\n<status>completed</status>\n</task-notification>" },
      },
      { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "[quiet]" }] } },
    ])
    expect(opened(parseClaude(raw, "s")).map(([, , own]) => own)).toEqual([false, false, true, false])
  })
})
