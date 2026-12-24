import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { clearUnreachable, knownUnreachable, markUnreachable } from "@sma1lboy/rove-core/machines/reachability.ts"
import { describe, expect, it, vi } from "vitest"

const box = { alias: "box", host: "box.local" }
const temp = () => mkdtempSync(join(tmpdir(), "rove-reach-"))

describe("a machine that did not answer", () => {
  it("is skipped until it answers, and an alias moved to another address is asked again", () => {
    const home = temp()
    const recheck = vi.fn()
    expect(knownUnreachable(box, home, recheck)).toBe(false)
    markUnreachable(box, 60_000, home)
    expect(knownUnreachable(box, home, recheck)).toBe(true)
    expect(knownUnreachable({ ...box, host: "other.local" }, home, recheck)).toBe(false)
    clearUnreachable("box", home)
    expect(knownUnreachable(box, home, recheck)).toBe(false)
    expect(recheck).not.toHaveBeenCalled()
  })

  it("is rechecked once in the background when that answer goes stale, and asked directly after an hour", () => {
    const home = temp()
    const recheck = vi.fn()
    markUnreachable(box, -1, home)
    expect(knownUnreachable(box, home, recheck)).toBe(true)
    expect(knownUnreachable(box, home, recheck)).toBe(true)
    expect(recheck.mock.calls).toEqual([["box"]])
    markUnreachable(box, -60 * 60_000, home)
    expect(knownUnreachable(box, home, recheck)).toBe(false)
  })
})
