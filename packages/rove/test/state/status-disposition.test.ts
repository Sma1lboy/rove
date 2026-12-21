import { statusDisposition } from "@sma1lboy/rove-daemon/daemon/activity/status-disposition.ts"
import { describe, expect, test } from "vitest"

describe("statusDisposition", () => {
  test.each(["blocked", "DONE", "", "in-review", "42"])("unknown status %j falls back to parked", (weird) => {
    expect(statusDisposition(weird)).toBe("parked")
  })

  test("shared vocabulary: hold parks like in_review; done is terminal in both stores", () => {
    expect(statusDisposition("hold")).toBe(statusDisposition("in_review"))
    expect(statusDisposition("done")).toBe("terminal")
  })
})
