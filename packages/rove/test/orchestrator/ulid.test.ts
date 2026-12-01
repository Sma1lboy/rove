import { ULID_ALPHABET, _resetUlidStateForTests, ulid } from "@sma1lboy/rove-core/orchestrator/index/ulid.ts"
import { beforeEach, describe, expect, it } from "vitest"

describe("ulid", () => {
  beforeEach(() => _resetUlidStateForTests())

  it("is 26 chars, all from the Crockford alphabet", () => {
    const id = ulid(0)
    expect(id).toMatch(new RegExp(`^[${ULID_ALPHABET}]{26}$`))
  })

  it("sorts lexicographically by timestamp", () => {
    const earlier = ulid(1000)
    const later = ulid(2000)
    expect(earlier < later).toBe(true)
    expect(earlier.slice(0, 10) < later.slice(0, 10)).toBe(true)
  })

  it("is strictly monotonic within the same millisecond", () => {
    const first = ulid(5000)
    const second = ulid(5000)
    const third = ulid(5000)
    expect(second > first).toBe(true)
    expect(third > second).toBe(true)
    expect(second.slice(0, 10)).toBe(first.slice(0, 10))
    expect(first.slice(0, 10)).toBe(third.slice(0, 10))
  })

  it("stays monotonic when the wall clock steps backward", () => {
    const first = ulid(9000)
    const second = ulid(8000)
    expect(second > first).toBe(true)
    expect(second.slice(0, 10)).toBe(first.slice(0, 10))
  })
})
