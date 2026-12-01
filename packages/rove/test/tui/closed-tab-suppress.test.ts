import { describe, expect, it } from "vitest"
import { isRecentlyClosedPtyKey, noteClosedPtyKey } from "../../src/tui/workspace/closed-tab-suppress"

describe("closed-tab-suppress", () => {
  it("suppresses a just-closed key and its split leaves, then expires", () => {
    noteClosedPtyKey("t1::tab-2", 1_000)
    expect(isRecentlyClosedPtyKey("t1::tab-2", 2_000)).toBe(true)
    expect(isRecentlyClosedPtyKey("t1::tab-2::leaf-2", 2_000)).toBe(true)
    expect(isRecentlyClosedPtyKey("t1::tab-3", 2_000)).toBe(false)
  })

  it("resurfaces after the TTL so an unkillable session is still reported", () => {
    noteClosedPtyKey("t2::tab-1", 0)
    expect(isRecentlyClosedPtyKey("t2::tab-1", 16_000)).toBe(false)
  })
})
