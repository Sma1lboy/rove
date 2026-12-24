import type { PtyChild, PtyDriver, PtyExit } from "@sma1lboy/rove-daemon/daemon/pty/pty-driver.ts"
import type { FrozenPtySession, PtyFreezeSink } from "@sma1lboy/rove-daemon/daemon/pty/pty-freeze-store.ts"
import { PtyHost } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"
import { describe, expect, it, vi } from "vitest"

class FakeChild {
  static nextPid = -1000
  readonly pid = FakeChild.nextPid++
  readonly written: string[] = []
  resized: { cols: number; rows: number } | null = null
  killed: NodeJS.Signals[] = []
  private settle!: (exit: PtyExit) => void
  readonly exited = new Promise<PtyExit>((resolve) => {
    this.settle = resolve
  })
  constructor(private readonly onData: (data: string | Uint8Array) => void) {}
  write(data: string): void {
    this.written.push(data)
    this.onData(data)
  }
  resize(cols: number, rows: number): void {
    this.resized = { cols, rows }
  }
  close(): void {}
  kill(signal: NodeJS.Signals): void {
    this.killed.push(signal)
    this.settle({ code: null, signal })
  }
  exit(code: number): void {
    this.settle({ code, signal: null })
  }
}

interface Harness {
  host: PtyHost
  children: FakeChild[]
  saved: Map<string, FrozenPtySession>
  writes: FrozenPtySession[]
  requests: Array<{ argv: readonly string[]; cwd: string }>
  failNextSpawn: () => void
}

function harness(): Harness {
  const children: FakeChild[] = []
  const saved = new Map<string, FrozenPtySession>()
  const writes: FrozenPtySession[] = []
  const requests: Array<{ argv: readonly string[]; cwd: string }> = []
  let failSpawn = false
  const driver: PtyDriver = (request) => {
    if (failSpawn) {
      failSpawn = false
      throw new Error("spawn denied")
    }
    requests.push({ argv: request.argv, cwd: request.cwd })
    const child = new FakeChild(request.onData)
    children.push(child)
    return child as unknown as PtyChild
  }
  const freeze: PtyFreezeSink = {
    save: (record) => {
      writes.push(record)
      saved.set(record.key, record)
    },
    drop: (key) => saved.delete(key),
  }
  return {
    children,
    saved,
    writes,
    requests,
    failNextSpawn: () => {
      failSpawn = true
    },
    host: new PtyHost({ driver, freeze }),
  }
}

const TOKEN = {}
const SINK = () => {}
const SPEC = { cwd: "/wt/t1", command: ["/bin/cat"], cols: 80, rows: 24 }

function replayText(replay: string): string {
  return Buffer.from(replay, "base64").toString("utf8")
}

describe("PtyHost freeze/restore", () => {
  it("freezes live output (throttled), on exit, and on flushFrozen", () => {
    const h = harness()
    h.host.open("t1::tab-1", SPEC, TOKEN, SINK)
    h.children[0].write("one")
    expect(h.saved.get("t1::tab-1")).toBeDefined()
    const first = h.saved.get("t1::tab-1")
    expect(replayText(first?.ringB64 ?? "")).toContain("one")

    h.children[0].write("two")
    expect(replayText(h.saved.get("t1::tab-1")?.ringB64 ?? "")).not.toContain("two")

    h.host.flushFrozen()
    expect(replayText(h.saved.get("t1::tab-1")?.ringB64 ?? "")).toContain("two")
  })

  it("periodic freezes follow appended bytes, not the 5s floor alone", () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date("2026-01-01T00:00:00Z"))
      const h = harness()
      h.host.open("t1::tab-1", SPEC, TOKEN, SINK)
      h.children[0].write("boot")
      expect(h.writes.length).toBe(1)

      for (let i = 0; i < 6; i++) {
        vi.setSystemTime(Date.now() + 10_000)
        h.children[0].write("x".repeat(1024))
      }
      expect(h.writes.length).toBe(2)

      vi.setSystemTime(Date.now() + 10_000)
      h.children[0].write("y".repeat(64 * 1024))
      expect(h.writes.length).toBe(3)

      vi.setSystemTime(Date.now() + 10_000)
      h.children[0].write("z".repeat(1024))
      expect(h.writes.length).toBe(3)

      vi.setSystemTime(Date.now() + 120_000)
      h.host.flushFrozen()
      expect(h.writes.length).toBe(4)
    } finally {
      vi.useRealTimers()
    }
  })

  it("a thawed corpse respawns IN PLACE on open: ring kept, caller spec wins", () => {
    const h = harness()
    h.host.open("t1::tab-1", SPEC, TOKEN, SINK)
    h.children[0].write("before-restart")
    h.host.flushFrozen()

    const h2 = harness()
    expect(h2.host.restoreFrozen([freezeOf(h.saved, "t1::tab-1")])).toBe(1)
    const row = h2.host.list().find((s) => s.key === "t1::tab-1")
    expect(row).toMatchObject({ alive: false, restored: true })

    const resumeSpec = { cwd: "/wt/t1", command: ["/bin/zsh", "-ilc", "claude --resume abc"] }
    const res = h2.host.open("t1::tab-1", resumeSpec, {}, () => {})
    expect(res).toMatchObject({ alive: true, created: false, respawned: true })
    expect(replayText(res.replay)).toContain("before-restart")
    expect(h2.requests[0].argv).toEqual(resumeSpec.command)
    expect(h2.host.list()[0]).toMatchObject({ alive: true, restored: undefined })

    h2.children[0].write("after")
    expect(h2.host.peek("t1::tab-1").offset).toBeGreaterThan(res.offset)
    const { launchedAt } = h2.host.peek("t1::tab-1")
    expect(replayText(h2.host.peek("t1::tab-1", launchedAt).data)).toBe("after")
  })

  it("respawn falls back to the FROZEN command when the open spec carries none", () => {
    const h = harness()
    h.host.open("t1::tab-1", SPEC, TOKEN, SINK)
    h.host.flushFrozen()
    const h2 = harness()
    h2.host.restoreFrozen([h.saved.get("t1::tab-1")!])
    const res = h2.host.open("t1::tab-1", { cwd: "/wt/t1" }, {}, () => {})
    expect(res.respawned).toBe(true)
    expect(h2.requests[0].argv).toEqual(["/bin/cat"])
  })

  it("a failed respawn degrades to an ordinary view-only corpse (no retry loop)", () => {
    const h = harness()
    h.host.open("t1::tab-1", SPEC, TOKEN, SINK)
    h.children[0].write("last words")
    h.host.flushFrozen()
    const h2 = harness()
    h2.host.restoreFrozen([h.saved.get("t1::tab-1")!])
    h2.failNextSpawn()
    const res = h2.host.open("t1::tab-1", SPEC, {}, () => {})
    expect(res).toMatchObject({ alive: false, created: false, respawned: false })
    expect(replayText(res.replay)).toContain("last words")
    expect(h2.host.list()[0]).toMatchObject({ alive: false, restored: undefined })
  })

  it("an ordinary (non-restored) corpse never respawns on open", async () => {
    const h = harness()
    h.host.open("t1::tab-1", SPEC, TOKEN, SINK)
    h.children[0].write("bye")
    h.children[0].exit(1)
    await vi.waitFor(() => expect(h.host.list()[0]).toMatchObject({ alive: false }))
    const res = h.host.open("t1::tab-1", SPEC, {}, () => {})
    expect(res).toMatchObject({ alive: false, respawned: false })
    expect(h.children.length).toBe(1)
  })

  it("a child that exited on its own thaws as an ordinary corpse: never restored, never respawned", async () => {
    const h = harness()
    h.host.open("t1::tab-1", SPEC, TOKEN, SINK)
    h.children[0].write("done")
    h.children[0].exit(0)
    await vi.waitFor(() => expect(h.saved.get("t1::tab-1")?.exit).toMatchObject({ code: 0 }))

    const h2 = harness()
    h2.host.restoreFrozen([freezeOf(h.saved, "t1::tab-1")])
    expect(h2.host.list()[0]).toMatchObject({ alive: false, restored: undefined })
    const res = h2.host.open("t1::tab-1", SPEC, {}, () => {})
    expect(res).toMatchObject({ alive: false, respawned: false })
    expect(h2.children.length).toBe(0)
  })

  it("a host shutdown leaves its sessions restorable: the children it ends are not recorded as exits", async () => {
    const h = harness()
    h.host.open("t1::tab-1", SPEC, TOKEN, SINK)
    h.children[0].write("work")
    await h.host.shutdown()

    const h2 = harness()
    h2.host.restoreFrozen([freezeOf(h.saved, "t1::tab-1")])
    expect(h2.host.list()[0]).toMatchObject({ alive: false, restored: true })
  })

  it("exit freezes the final state (exit record included); kill DROPS the record", async () => {
    const h = harness()
    h.host.open("t1::tab-1", SPEC, TOKEN, SINK)
    h.children[0].write("dying words")
    h.children[0].exit(3)
    await vi.waitFor(() => expect(h.saved.get("t1::tab-1")?.exit).toMatchObject({ code: 3 }))
    const record = h.saved.get("t1::tab-1")
    expect(replayText(record?.ringB64 ?? "")).toContain("dying words")

    await h.host.kill("t1::tab-1")
    expect(h.saved.has("t1::tab-1")).toBe(false)
  })

  it("shutdown freezes everything but keeps the records (host restart ≠ close)", async () => {
    const h = harness()
    h.host.open("t1::tab-1", SPEC, TOKEN, SINK)
    h.children[0].write("work")
    await h.host.shutdown()
    expect(h.saved.has("t1::tab-1")).toBe(true)
    expect(h.children[0].killed.length).toBeGreaterThan(0)
  })

  it("the warm spare never freezes (internal key)", () => {
    const h = harness()
    h.host.warm("/wt/t1", "/bin/zsh")
    h.host.flushFrozen()
    expect([...h.saved.keys()].every((k) => !k.startsWith("::"))).toBe(true)
  })
})

function freezeOf(saved: Map<string, FrozenPtySession>, key: string): FrozenPtySession {
  const record = saved.get(key)
  if (!record) throw new Error(`no frozen record for ${key}`)
  return record
}
