import { expect, test } from "bun:test"
import { engineInputRows, engineInputTyped } from "@sma1lboy/rove-core/engine/screen/screen-input.ts"
import type { ScreenRow, ScreenRun } from "@sma1lboy/rove-core/types/screen-chat.ts"

const row = (...runs: (string | ScreenRun)[]): ScreenRow =>
  runs.map((run) => (typeof run === "string" ? { text: run } : run))
const RULE = row("─".repeat(40))
const TALK = [row("⏺ done"), row()]

test("the rows an engine's empty input box takes at the foot of the screen, and none once it holds text or a menu", () => {
  const claude = [
    ...TALK,
    RULE,
    row({ text: "❯ ", dim: true }, { text: "Try a prompt", dim: true }),
    RULE,
    row("  ⏵⏵ auto"),
  ]
  expect(engineInputRows("claude", claude)).toBe(4)
  expect(engineInputRows("antigravity", [...TALK, RULE, row(">"), RULE])).toBe(3)
  const codex = [...TALK, row("› ", { text: "Ask Codex to do anything", dim: true }), row(), row("  GPT · ~/i/rove")]
  expect(engineInputRows("codex", codex)).toBe(4)

  expect(
    engineInputRows("claude", [...TALK, RULE, row({ text: "❯ ", dim: true }, "fix it"), RULE, row("  auto")]),
  ).toBe(0)
  expect(engineInputRows("claude", [...TALK, RULE, row("❯ 1. Yes"), row("  2. No"), RULE, row("  esc")])).toBe(0)
  expect(
    engineInputRows("codex", [...TALK, row("› 1. Yes, proceed (y)"), row(), row("  Press enter to confirm")]),
  ).toBe(0)
  expect(engineInputRows("claude", [...claude, row()])).toBe(0)
  expect(engineInputRows("opencode", claude)).toBe(0)
})

test("text typed into an engine's input box is seen, on one line or several, and its placeholder or a reply is not", () => {
  const claude = (...typed: ScreenRow[]) => [...TALK, RULE, ...typed, RULE, row("  ⏵⏵ auto")]
  expect(engineInputTyped("claude", claude(row({ text: "❯ ", dim: true }, "fix it")))).toBe(true)
  expect(engineInputTyped("claude", claude(row({ text: "❯ ", dim: true }, "one"), row("  two")))).toBe(true)
  expect(engineInputTyped("codex", [...TALK, row("› half a thought"), row(), row("  GPT")])).toBe(true)
  expect(engineInputTyped("claude", claude(row({ text: "❯ ", dim: true }, { text: "Try a prompt", dim: true })))).toBe(
    false,
  )
  expect(engineInputTyped("claude", TALK)).toBe(false)
  expect(engineInputTyped("opencode", claude(row("❯ fix it")))).toBe(false)
})
