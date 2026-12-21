import type { PtyChild, PtyDriver, PtyExit } from "@sma1lboy/rove-daemon/daemon/pty/pty-driver.ts"
import { PtyHost } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"
import { describe, expect, it, vi } from "vitest"

const SPEC = { cwd: "/wt/t1", command: ["/bin/cat"], cols: 80, rows: 24 }
const KEY = "t1::tab-1"

class FakeChild {
  readonly pid = 1
  private settle!: (exit: PtyExit) => void
  readonly exited = new Promise<PtyExit>((resolve) => {
    this.settle = resolve
  })
  constructor(private readonly settleOnKill: boolean) {}
  write(): void {}
  resize(): void {}
  close(): void {}
  kill(signal: NodeJS.Signals): void {
    if (this.settleOnKill) this.settle({ code: null, signal })
  }
}

function hostWithChild(settleOnKill = true): { host: PtyHost; generation: () => string } {
  const driver: PtyDriver = () => new FakeChild(settleOnKill) as unknown as PtyChild
  const host = new PtyHost({ driver })
  return {
    host,
    generation: () => {
      const info = host.list().find((s) => s.key === KEY)
      if (!info?.generation) throw new Error("no session generation")
      return info.generation
    },
  }
}

describe("PtyHost.killIfGeneration", () => {
  it("reports the compare-and-remove it completed, not a kill it only dispatched", () => {
    const { host, generation } = hostWithChild()
    host.open(KEY, SPEC, {}, () => {})
    expect(host.killIfGeneration(KEY, generation())).toEqual({ accepted: true })
    expect(host.killIfGeneration(KEY, "whatever")).toEqual({ accepted: false, reason: "missing-session" })
  })

  it("refuses a stale generation without touching the live session", () => {
    const { host, generation } = hostWithChild()
    host.open(KEY, SPEC, {}, () => {})
    expect(host.killIfGeneration(KEY, "an-older-generation")).toEqual({
      accepted: false,
      reason: "generation-mismatch",
    })
    expect(generation()).toEqual(expect.any(String))
  })

  it("routes a failed teardown to daemon.log under a tag", async () => {
    const { host, generation } = hostWithChild(false)
    const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true)
    try {
      host.open(KEY, SPEC, {}, () => {
        throw new Error("client socket is gone")
      })
      expect(host.killIfGeneration(KEY, generation())).toEqual({ accepted: true })
      await vi.waitFor(
        () => {
          const written = stderr.mock.calls.map((call) => String(call[0])).join("")
          expect(written).toContain("daemon error [pty-kill]")
          expect(written).toContain("client socket is gone")
        },
        { timeout: 5000 },
      )
    } finally {
      stderr.mockRestore()
    }
  })
})
