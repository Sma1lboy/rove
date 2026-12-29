import { describe, expect, test } from "bun:test"
import { t } from "../src/i18n/index.ts"

describe("t", () => {
  test("a count of one reads the key's One sibling, other counts the key", () => {
    expect(t("review.count", { count: 1 })).toBe("1 note not sent")
    expect(t("review.count", { count: 2 })).toBe("2 notes not sent")
    expect(t("preview.sent", { count: 0, agent: "Claude" })).toBe("Sent 0 notes to Claude")
  })
})
