// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"


async function freshModule(html: string) {
  vi.resetModules()
  document.head.innerHTML = html
  return await import("../src/lib/web-token.ts")
}

describe("web token", () => {
  beforeEach(() => {
    document.head.innerHTML = ""
    sessionStorage.clear()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.head.innerHTML = ""
    sessionStorage.clear()
  })

  it("reads the token the daemon injected into the served HTML", async () => {
    const { webToken } = await freshModule('<meta name="rove-web-token" content="tok-123">')
    expect(webToken()).toBe("tok-123")
  })

  it("appends it as a query param for the WebSocket, which cannot set headers", async () => {
    const { withWebTokenQuery } = await freshModule('<meta name="rove-web-token" content="tok 123">')
    expect(withWebTokenQuery("/pty")).toBe("/pty?token=tok%20123")
    expect(withWebTokenQuery("/pty?tab=1")).toBe("/pty?tab=1&token=tok%20123")
  })

  it("remembers the entry token for later loads that carry no meta tag", async () => {
    const first = await freshModule('<meta name="rove-web-token" content="tok-entry">')
    expect(first.webToken()).toBe("tok-entry")

    const reload = await freshModule("")
    expect(reload.webToken()).toBe("tok-entry")
  })

  it("survives storage that throws (Safari private mode)", async () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => {
        throw new Error("denied")
      },
      setItem: () => {
        throw new Error("denied")
      },
    })
    const { webToken } = await freshModule('<meta name="rove-web-token" content="tok-nostore">')
    expect(webToken()).toBe("tok-nostore")
  })

  it("leaves requests untouched when no token was injected (vite dev)", async () => {
    const { withWebTokenQuery } = await freshModule("")
    expect(withWebTokenQuery("/pty")).toBe("/pty")
  })
})
