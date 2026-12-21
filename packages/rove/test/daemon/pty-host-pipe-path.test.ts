import { isWindowsPipePath, windowsPipePath } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { describe, expect, test } from "vitest"

describe("windowsPipePath", () => {
  test("is stable per home + role, and distinct across both", () => {
    const a = windowsPipePath("C:\\Users\\dev", "pty")
    expect(a).toBe(windowsPipePath("C:\\Users\\dev", "pty"))
    expect(a).toMatch(/^\\\\\.\\pipe\\rove-[0-9a-f]{8}-pty$/)
    expect(a).not.toBe(windowsPipePath("C:\\Users\\dev\\sandbox", "pty"))
    expect(a).not.toBe(windowsPipePath("C:\\Users\\dev", "daemon"))
  })
})

describe("isWindowsPipePath", () => {
  test("recognises both pipe spellings and rejects filesystem socket paths", () => {
    expect(isWindowsPipePath("\\\\.\\pipe\\rove-abc12345-pty")).toBe(true)
    expect(isWindowsPipePath("//./pipe/rove-abc12345-pty")).toBe(true)
    expect(isWindowsPipePath("/Users/dev/.rove/pty.sock")).toBe(false)
    expect(isWindowsPipePath("C:\\Users\\dev\\.rove\\pty.sock")).toBe(false)
    expect(isWindowsPipePath("/tmp/rove-abc12345-pty.sock")).toBe(false)
  })
})
