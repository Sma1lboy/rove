import { contextChip } from "@sma1lboy/rove-core/lib/pure/display/usage-core.ts"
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
      amountText: "124k/200k",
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
      amountText: "100k/200k",
      resetText: "",
      tone: "ok",
    })
  })

  test("a prompt over the advertised window reads as full, not 103%", () => {
    expect(contextChip({ contextTokens: 210_000, contextWindowTokens: 200_000 })).toMatchObject({
      percentText: "100%",
      amountText: "210k/200k",
    })
    expect(contextChip({ contextTokens: -5, contextWindowTokens: 200_000 })?.percentText).toBe("0%")
  })

  test("the token amount follows the used/left setting, like the percent beside it", () => {
    const usage = { contextTokens: 8_400, contextWindowTokens: 1_000_000 }
    expect(contextChip(usage, "used")).toMatchObject({ percentText: "1%", amountText: "8.4k/1M" })
    expect(contextChip(usage, "left")).toMatchObject({ percentText: "99%", amountText: "992k/1M" })
    expect(contextChip({ contextTokens: 210_000, contextWindowTokens: 200_000 }, "left")?.amountText).toBe("0/200k")
  })
})
