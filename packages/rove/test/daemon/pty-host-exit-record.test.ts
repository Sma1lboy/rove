import type { PtyChild, PtyDriver, PtyExit } from "@sma1lboy/rove-daemon/daemon/pty/pty-driver.ts"
import { PtyHost } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"
import type { PtySessionEndInfo } from "@sma1lboy/rove-daemon/daemon/pty/pty-observability.ts"
import { describe, expect, it } from "vitest"

class FakeChild {
  static nextPid = -2000
  readonly pid = FakeChild.nextPid++
  private settle!: (exit: PtyExit) => void
  readonly exited = new Promise<PtyExit>((resolve) => {
    this.settle = resolve
  })
  constructor(private readonly onData: (data: string | Uint8Array) => void) {}
  write(data: string): void {
    this.onData(data)
  }
  resize(): void {}
  close(): void {}
  kill(signal: NodeJS.Signals): void {
    this.settle({ code: null, signal })
  }
  die(signal: NodeJS.Signals): void {
    this.settle({ code: null, signal })
  }
}

function harness(): { host: PtyHost; children: FakeChild[]; records: PtySessionEndInfo[] } {
  const children: FakeChild[] = []
  const records: PtySessionEndInfo[] = []
  const driver: PtyDriver = (request) => {
    const child = new FakeChild(request.onData)
    children.push(child)
    return child as unknown as PtyChild
  }
  return { children, records, host: new PtyHost({ driver, onSessionExit: (info) => records.push(info) }) }
}

const SPEC = { cwd: "/wt/t1", command: ["/bin/cat"], cols: 80, rows: 24 }

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

describe("PtyHost death records", () => {
  it("records a child that died on its own", async () => {
    const h = harness()
    h.host.open("t1::tab-1", SPEC, {}, () => {})
    h.children[0].write("boom")
    h.children[0].die("SIGKILL")
    await settle()

    expect(h.records).toHaveLength(1)
    expect(h.records[0]).toMatchObject({ key: "t1::tab-1", exit: { code: null, signal: "SIGKILL" } })
    expect(h.records[0]?.tail).toContain("boom")
  })

  it("reports a session each time it spawns, so its older death record can be dropped", async () => {
    const spawned: string[] = []
    const driver: PtyDriver = (request) => new FakeChild(request.onData) as unknown as PtyChild
    const host = new PtyHost({ driver, onSessionSpawned: (key) => spawned.push(key) })
    host.open("t1::tab-1", SPEC, {}, () => {})
    host.open("t1::tab-1", SPEC, {}, () => {})
    expect(spawned).toEqual(["t1::tab-1"])
  })

  it("records who closed a session without copying private output", async () => {
    const h = harness()
    h.host.open("t1::tab-1", SPEC, {}, () => {})
    h.children[0].write("private")
    await h.host.kill("t1::tab-1")
    h.host.open("t1::tab-1", SPEC, {}, () => {})
    await h.host.kill("t1::tab-1", "rove-update")
    await settle()

    expect(h.records).toMatchObject([
      { reason: "owner-stop", tail: "" },
      { reason: "rove-update", tail: "" },
    ])
  })
})
