import { contextChip } from "@sma1lboy/rove-core/lib/usage-core.ts"
import { describe, expect, test } from "vitest"

describe("contextChip", () => {
  test("absent data renders nothing — three ways", () => {
    expect(contextChip(undefined)).toBeNull()
    expect(contextChip(null)).toBeNull()
    expect(contextChip({ contextTokens: 120_000 })).toBeNull()
    expect(contextChip({ contextTokens: 1, contextWindowTokens: 0 })).toBeNull()
  })

  test("an engine-reported reading is an exact percent, tone by fullness", () => {
    expect(contextChip({ contextTokens: 124_000, contextWindowTokens: 200_000 })).toEqual({
      label: "ctx",
      percentText: "62%",
      resetText: "",
      tone: "ok",
    })
    expect(contextChip({ contextTokens: 160_000, contextWindowTokens: 200_000 })?.tone).toBe("warn")
    expect(contextChip({ contextTokens: 195_000, contextWindowTokens: 200_000 })?.tone).toBe("crit")
  })

  test("an ESTIMATED reading is suffixed, so it never reads as engine-reported", () => {
    expect(contextChip({ contextTokens: 100_000, contextWindowTokens: 200_000, approximate: true })).toEqual({
      label: "ctx",
      percentText: "50%~",
      resetText: "",
      tone: "ok",
    })
  })

  test("a prompt over the advertised window reads as full, not 103%", () => {
    expect(contextChip({ contextTokens: 210_000, contextWindowTokens: 200_000 })?.percentText).toBe("100%")
    expect(contextChip({ contextTokens: -5, contextWindowTokens: 200_000 })?.percentText).toBe("0%")
  })
})
