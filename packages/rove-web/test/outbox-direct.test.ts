import { expect, test } from "bun:test"
import { parseJsonl as claude } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history-parse.ts"
import { normalizeCodexContent } from "@sma1lboy/rove-core/engine/adapters/codex-local/normalize.ts"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { t } from "../src/i18n/index.ts"
import type { AppModel } from "../src/model.ts"
import { Outbox, keptOutbox, landed, outbox } from "../src/transcript/outbox.tsx"
import { EMPTY, addPage, visibleEntries } from "../src/transcript/transcript-data.ts"

test("late mid-turn and post-interrupt receipts clear idle timeouts, including across reload", () => {
  const raw = [
    '{"type":"queue-operation","operation":"enqueue","content":"checkx哎"}',
    '{"type":"attachment","timestamp":"2026-12-12T19:04:16.164Z","attachment":{"type":"queued_command","prompt":"dns挂了不知道为啥","hostsOwnTurn":true}}',
    '{"type":"attachment","timestamp":"2026-12-12T19:04:18.476Z","attachment":{"type":"queued_command","prompt":"checkx哎","hostsOwnTurn":true}}',
    '{"type":"queue-operation","operation":"remove","content":"checkx哎","reason":"absorbed_mid_turn"}',
    '{"type":"user","message":{"role":"user","content":[{"type":"text","text":"[Request interrupted by user for tool use]"}]}}',
    '{"type":"user","timestamp":"2026-12-12T19:05:48.011Z","message":{"role":"user","content":"感觉personalbot可以停止了好吧"}}',
  ]
  const timeout = { waits: true, failed: t("chatbar.notArrived") }
  const items = [
    { id: 1, waits: true, text: "dns挂了不知道为啥" },
    { id: 2, ...timeout, text: "checkx哎" },
    { id: 3, ...timeout, text: "感觉personalbot可以停止了好吧" },
    { id: 4, ...timeout, text: "missing" },
    { id: 5, waits: true, text: "checkx哎", failed: "bridge refused" },
  ]
  const kept = keptOutbox(JSON.stringify({ items: { bot: items }, since: items.map(({ id }) => [id, 9]) }))
  const page = (lines: string[]) => visibleEntries(addPage(EMPTY, claude(lines.join("\n"), "s"), 10))
  const seen = (lines: string[]) => {
    const entries = page(lines)
    return landed(kept.items.bot ?? [], new Map(kept.since), entries).map((item) => item.id)
  }
  expect(seen(raw.slice(0, 1))).toEqual([])
  expect(seen(raw.slice(0, 2))).toEqual([1])
  const before = outbox.get()
  const render = (lines: string[]) => {
    const entries = page(lines)
    return renderToStaticMarkup(
      createElement(Outbox, { model: {} as AppModel, taskId: "bot", tabId: "tab-1", entries }),
    )
  }
  try {
    outbox.set({ "bot/tab-1": kept.items.bot ?? [] })
    expect(render(raw.slice(0, 2))).toContain("感觉personalbot可以停止了好吧")
    const html = render(raw)
    expect(html).not.toContain("感觉personalbot可以停止了好吧")
    expect(html).toContain("missing")
    expect(html).toContain("bridge refused")
  } finally {
    outbox.set(before)
  }
  expect(seen(raw)).toEqual([1, 2, 3])
})

test("only a new user input reconciles a timed out direct send in a rollout", () => {
  const blocks = normalizeCodexContent([{ type: "input_text", text: "continue" }])
  const entries = visibleEntries(addPage(EMPTY, [{ role: "user", blocks }], 8))
  const item = { id: 1, waits: true, text: "continue", failed: { unconfirmed: true as const } }
  expect(landed([item], new Map([[1, 8]]), entries)).toEqual([])
  expect(landed([item], new Map([[1, 7]]), entries)).toEqual([item])
})
