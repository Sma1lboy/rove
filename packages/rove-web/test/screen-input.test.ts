import { expect, test } from "bun:test"
import { engineInputRows, engineInputTyped, engineWaits } from "@sma1lboy/rove-core/engine/screen/screen-input.ts"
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

test("Claude puts a no-break space after its mark: a suggested message is not typed text, a draft is, and a menu is a menu", () => {
  const box = (...runs: ScreenRun[]) => [...TALK, RULE, row({ text: "❯\u00a0" }, ...runs), RULE, row("  ⏵⏵ auto")]
  const suggested = box({ text: "Run the tests again", dim: true })
  expect(engineWaits("claude", suggested)).toEqual({ for: "input" })
  expect(engineInputTyped("claude", suggested)).toBe(false)
  expect(engineInputRows("claude", suggested)).toBe(4)

  const draft = box({ text: "fix it" })
  expect(engineWaits("claude", draft)).toEqual({ for: "input" })
  expect(engineInputTyped("claude", draft)).toBe(true)
  expect(engineInputRows("claude", draft)).toBe(0)

  const menu = [...TALK, row(" ❯\u00a01. Yes"), row("   2. No"), row(), row(" Enter to confirm · Esc to cancel")]
  expect(engineWaits("claude", menu)).toEqual({ for: "menu", option: "Yes" })
  const unnumbered = [...TALK, row(" ❯\u00a0No, exit"), row("   Yes"), row(), row(" enter to confirm · esc to cancel")]
  expect(engineWaits("claude", unnumbered)).toEqual({ for: "menu", option: "No, exit" })
})
