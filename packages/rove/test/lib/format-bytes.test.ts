import { formatBytes } from "@sma1lboy/rove-core/lib/pure/display/format-bytes.ts"
import { describe, expect, test } from "vitest"

describe("formatBytes", () => {
  test("picks a sane unit", () => {
    expect(formatBytes(340)).toBe("340 B")
    expect(formatBytes(1536)).toBe("1.5 KB")
    expect(formatBytes(2 * 1024 * 1024)).toBe("2.0 MB")
    expect(formatBytes(3 * 1024 * 1024 * 1024)).toBe("3.0 GB")
  })

  test("a quotient that rounds up to 100 renders as an integer, not 100.0", () => {
    expect(formatBytes(102349)).toBe("100 KB")
    expect(formatBytes(Math.round(99.96 * 1024 * 1024))).toBe("100 MB")
    expect(formatBytes(102297)).toBe("99.9 KB")
  })

  test("promotes at the unit boundary instead of rendering 1024", () => {
    expect(formatBytes(1024 * 1024 - 512)).toBe("1.0 MB")
    expect(formatBytes(1024 * 1024 - 1)).toBe("1.0 MB")
    expect(formatBytes(1024 * 1024)).toBe("1.0 MB")
    expect(formatBytes(1024 * 1024 * 1024 - 1)).toBe("1.0 GB")
    expect(formatBytes(1024 * 1024 - 513)).toBe("1023 KB")
  })
})
