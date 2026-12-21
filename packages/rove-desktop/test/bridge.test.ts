import { describe, expect, test } from "bun:test"
import { preferredPortFor } from "../src/shell/bridge"

describe("preferredPortFor", () => {
  test("derives a deterministic port in [47000, 48999] per profile key", () => {
    const a1 = preferredPortFor("/Users/demo/Library/Application Support/Rove")
    const a2 = preferredPortFor("/Users/demo/Library/Application Support/Rove")
    const b = preferredPortFor("/tmp/rove-sandbox-profile")
    expect(a1).toBe(a2)
    expect(a1).toBeGreaterThanOrEqual(47_000)
    expect(a1).toBeLessThan(49_000)
    expect(b).toBeGreaterThanOrEqual(47_000)
    expect(b).toBeLessThan(49_000)
    expect(a1).not.toBe(b)
  })
})
