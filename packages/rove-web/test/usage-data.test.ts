import { describe, expect, test } from "bun:test"
import { localDay } from "@sma1lboy/rove-core/lib/pure/local-day.ts"
import { byEngineModel, lastDays, normalizeModel, receiptOf } from "@sma1lboy/rove-core/usage-stats/receipt.ts"
import { locale } from "../src/i18n/index.ts"
import { maskName, runway, usd } from "../src/usage/usage-data.ts"

const HOUR = 3_600_000
const NOW = new Date(2026, 10, 6, 15, 0, 0).getTime()
const turn = (id: string, hoursAgo: number, tokens: number, extra: Record<string, unknown> = {}) => ({
  taskId: id,
  vendor: "claude",
  model: "opus",
  startedAt: NOW - hoursAgo * HOUR,
  endedAt: NOW - hoursAgo * HOUR + 60_000,
  usage: { input_tokens: tokens, output_tokens: 0 },
  ...extra,
})

describe("the usage window", () => {
  test("turns land on their local day, per engine, and quiet days stay in the window", () => {
    const window = lastDays([turn("a", 1, 100), turn("b", 2, 50, { vendor: "codex" }), turn("c", 26, 10)], NOW, 14, 500)
    expect(window.days).toHaveLength(14)
    const today = window.days.at(-1)
    expect(today).toMatchObject({ day: localDay(NOW), turns: 2, tokens: 150, byEngine: { claude: 100, codex: 50 } })
    expect(window.days.at(-2)).toMatchObject({ turns: 1, tokens: 10 })
    expect(window.days[0]).toMatchObject({ turns: 0, tokens: 0 })
    expect(window.cutoff).toBeNull()
  })

  test("a full page marks the oldest day and anything before it as partial", () => {
    const turns = [turn("a", 1, 1), turn("b", 50, 1), turn("c", 74, 1)]
    const window = lastDays(turns, NOW, 14, 3)
    expect(window.cutoff?.day).toBe(localDay(NOW - 74 * HOUR))
    const partial = window.days.filter((day) => day.partial).map((day) => day.day)
    expect(partial.at(-1)).toBe(localDay(NOW - 74 * HOUR))
    expect(window.days.at(-1)?.partial).toBe(false)
  })

  test("engine/model rows rank by tokens; an engine that reports no tokens counts turns only", () => {
    const turns = [
      turn("a", 1, 5),
      turn("b", 2, 90),
      turn("b", 3, 10, { model: "sonnet" }),
      turn("c", 4, 0, { usage: undefined }),
    ]
    expect(byEngineModel(turns).map((row) => [row.model, row.tokens, row.turns])).toEqual([
      ["opus", 95, 3],
      ["sonnet", 10, 1],
    ])
  })

  test("normalizes redundant engine prefixes and filters zero-token synthetic turns", () => {
    expect(normalizeModel("claude", "claude/claude-opus-5-5")).toBe("claude-opus-5-5")
    expect(normalizeModel("claude", "group/tonight-fable-5-2")).toBe("group/tonight-fable-5-2")
    expect(normalizeModel("claude", "<synthetic>")).toBe("unknown")
    expect(normalizeModel("codex", "/Users/ada/llama.gguf")).toBe("/Users/ada/llama.gguf")
    const turns = [
      turn("a", 1, 100, { model: "claude-opus-5-5" }),
      turn("b", 2, 50, { model: "claude/claude-opus-5-5" }),
      turn("c", 3, 25, { model: "group/tonight-fable-5-2" }),
      turn("d", 4, 0, { model: "<synthetic>" }),
      turn("e", 5, 10, { model: "<synthetic>" }),
    ]
    expect(byEngineModel(turns).map((row) => [row.model, row.tokens, row.turns])).toEqual([
      ["claude-opus-5-5", 150, 2],
      ["group/tonight-fable-5-2", 25, 1],
      ["unknown", 10, 1],
    ])
  })
})

test("a receipt names a local model by its file, keeps other names, and counts only its own days", () => {
  const local = [
    "/Users/ada/llama.gguf",
    "file:///Users/ada/llama.gguf",
    "claude//Users/ada/llama.gguf",
    "claude/file:///Users/ada/llama.gguf",
    "ollama//Users/ada/llama.gguf",
    "~/models/llama.gguf",
    "C:\\Users\\ada\\llama.gguf",
    "claude/C:/Users/ada/llama.gguf",
  ]
  const turns = [...local, "group/tonight-fable-5-2", "claude/claude-opus-5-5"].map((model) =>
    turn("a", 1, 10, { model }),
  )
  const receipt = receiptOf([...turns, turn("a", 15 * 24, 900)], NOW, 14)
  expect(receipt.models.map((row) => [row.model, row.turns])).toEqual([
    ["llama.gguf", local.length],
    ["group/tonight-fable-5-2", 1],
    ["claude-opus-5-5", 1],
  ])
  expect(receipt.models.reduce((sum, row) => sum + row.tokens, 0)).toBe(
    receipt.days.reduce((sum, day) => sum + day.tokens, 0),
  )
})

describe("quota runway", () => {
  const window = (percent: number, resetsInHours: number, label = "5h") => ({
    kind: "session",
    label,
    percent,
    resetsAt: NOW + resetsInHours * HOUR,
  })

  test("fills before the reset at the pace so far, else lasts", () => {
    expect(runway(window(60, 2), NOW)).toEqual({ kind: "lasts" })
    expect(runway(window(80, 3), NOW)).toEqual({ kind: "full", at: NOW + 0.5 * HOUR })
  })

  test("says nothing early in a window, when the pace is noise", () => {
    expect(runway(window(3, 4.9), NOW)).toBeNull()
    expect(runway(window(30, 4), NOW)).not.toBeNull()
  })

  test("says nothing without a length, a reset time or any use", () => {
    expect(runway(window(0, 2), NOW)).toBeNull()
    expect(runway(window(50, 2, "opus"), NOW)).toBeNull()
    expect(runway({ kind: "session", label: "5h", percent: 50, resetsAt: null }, NOW)).toBeNull()
  })
})

test("cost is formatted for the UI language's locale, not the computer's region", () => {
  const before = locale.get()
  try {
    locale.set("en")
    expect(usd(3.21)).toBe("$3.21")
    locale.set("zh")
    expect(usd(3.21)).toBe("US$3.21")
    expect(usd(120)).toBe("US$120")
  } finally {
    locale.set(before)
  }
})

test("a masked account name keeps two letters and the mail domain", () => {
  expect(maskName("someone@example.com")).toBe("so•••@example.com")
  expect(maskName("Work profile")).toBe("Wo•••")
  expect(maskName("")).toBe("")
})
