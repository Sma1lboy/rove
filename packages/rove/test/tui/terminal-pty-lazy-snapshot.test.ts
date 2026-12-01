import { describe, expect, it, vi } from "vitest"
import { FakeTransportPty, rowsText, settleRefresh } from "./pty-fake"

describe("XtermTaskPty lazy snapshot (no subscribers)", () => {
  it("defers the rebuild until capture(), then serves it without re-converting", async () => {
    const pty = new FakeTransportPty({ taskId: "t1", cwd: "/wt" })
    // biome-ignore lint/suspicious/noExplicitAny: reaching a private method to observe laziness
    const refresh = vi.spyOn(pty as any, "refreshSnapshot")

    await pty.pump("hello from background\r\n")
    await settleRefresh()
    expect(refresh).not.toHaveBeenCalled()

    expect(rowsText(pty.capture())).toContain("hello from background")
    expect(refresh).toHaveBeenCalledTimes(1)

    pty.capture()
    pty.captureCursor()
    expect(refresh).toHaveBeenCalledTimes(1)

    pty.kill()
  })

  it("primes a late onData subscriber with fresh content, not the stale snapshot", async () => {
    const pty = new FakeTransportPty({ taskId: "t1", cwd: "/wt" })
    await pty.pump("first output\r\n")
    await settleRefresh()

    const primed: string[] = []
    pty.onData((snap) => primed.push(rowsText(snap)))
    expect(primed).toHaveLength(1)
    expect(primed[0]).toContain("first output")

    pty.kill()
  })
})
