import { afterEach, describe, expect, it, vi } from "vitest"
import { withWebTokenQuery } from "../src/lib/web-token.ts"

describe("withWebTokenQuery", () => {
  afterEach(() => vi.unstubAllEnvs())

  it("appends the token as a query param, since a WebSocket cannot set headers", () => {
    vi.stubEnv("VITE_ROVE_WEB_TOKEN", "tok 123")
    expect(withWebTokenQuery("/pty")).toBe("/pty?token=tok%20123")
    expect(withWebTokenQuery("/pty?tab=1")).toBe("/pty?tab=1&token=tok%20123")
  })

  it("leaves the url alone without a token", () => {
    vi.stubEnv("VITE_ROVE_WEB_TOKEN", "")
    expect(withWebTokenQuery("/pty")).toBe("/pty")
  })
})
