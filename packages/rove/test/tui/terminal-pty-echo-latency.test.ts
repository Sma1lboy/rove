import { afterEach, describe, expect, it, vi } from "vitest"
import { SNAPSHOT_COALESCE_MS } from "../../src/tui/panes/terminal/pty-xterm-base"
import { FakeTransportPty } from "./pty-fake"

describe("XtermTaskPty snapshot coalesce", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it("publishes output arriving at an idle terminal without waiting a frame", async () => {
    const pty = new FakeTransportPty({ taskId: "t1", cwd: "/wt" })
    let published = 0
    pty.onData(() => {
      published++
    })

    await pty.pump("x")
    expect(published).toBe(1)

    pty.kill()
  })

  it("still coalesces a burst to at most one snapshot per frame", async () => {
    const pty = new FakeTransportPty({ taskId: "t2", cwd: "/wt" })
    let published = 0
    pty.onData(() => {
      published++
    })

    await pty.pump("first")
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] })
    vi.advanceTimersByTime(SNAPSHOT_COALESCE_MS)
    published = 0
    for (let i = 0; i < 40; i++) {
      const pumped = pty.pump(`chunk ${i}\r\n`)
      await vi.advanceTimersByTimeAsync(0)
      await pumped
    }
    expect(published).toBe(1)
    vi.advanceTimersByTime(SNAPSHOT_COALESCE_MS)
    expect(published).toBe(2)

    pty.kill()
  })

  it("re-arms the leading edge once the window has passed", async () => {
    const pty = new FakeTransportPty({ taskId: "t3", cwd: "/wt" })
    let published = 0
    pty.onData(() => {
      published++
    })

    vi.useFakeTimers({ toFake: ["Date"] })
    await pty.pump("one")
    expect(published).toBe(1)

    vi.setSystemTime(Date.now() + SNAPSHOT_COALESCE_MS + 1)
    await pty.pump("two")
    expect(published).toBe(2)

    pty.kill()
  })
})
