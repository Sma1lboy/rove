import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { DaemonFrame } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { fileFreezeSink, loadFrozenSessions } from "@sma1lboy/rove-daemon/daemon/pty/pty-freeze-store.ts"
import { PtyHost } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"

const hosts: PtyHost[] = []
const dirs: string[] = []

function makeHost(opts: ConstructorParameters<typeof PtyHost>[0] = {}): PtyHost {
  const host = new PtyHost(opts)
  hosts.push(host)
  return host
}

function makeFreezeDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "rove-pty-freeze-bun-"))
  dirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(hosts.splice(0).map((host) => host.killAll()))
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function collector(): { frames: DaemonFrame[]; sink: (frame: DaemonFrame) => void } {
  const frames: DaemonFrame[] = []
  return { frames, sink: (frame) => frames.push(frame) }
}

function dataText(frames: DaemonFrame[]): string {
  let out = ""
  for (const frame of frames) {
    if (frame.type === "event" && frame.name === "pty.data") {
      out += Buffer.from((frame.payload as { data: string }).data, "base64").toString("utf8")
    }
  }
  return out
}

async function until(cond: () => boolean, ms = 3000): Promise<void> {
  const start = Date.now()
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error("timeout waiting for condition")
    await new Promise((r) => setTimeout(r, 20))
  }
}

const SPEC = { cwd: process.cwd(), command: ["/bin/cat"], cols: 40, rows: 10 }

describe("PtyHost freeze/restore with real PTYs", () => {
  test("a host restart restores the session: scrollback replays, the respawned child works", async () => {
    const freezeDir = makeFreezeDir()
    const hostA = makeHost({ freeze: fileFreezeSink(freezeDir) })
    const first = collector()
    hostA.open("t1::tab-1", SPEC, {}, first.sink)
    hostA.write("t1::tab-1", "before-restart\n")
    await until(() => dataText(first.frames).includes("before-restart"))

    await hostA.shutdown()
    expect(hosts.splice(0).includes(hostA)).toBe(true)
    const records = loadFrozenSessions(freezeDir)
    expect(records.map((r) => r.key)).toEqual(["t1::tab-1"])

    const hostB = makeHost({ freeze: fileFreezeSink(freezeDir) })
    expect(hostB.restoreFrozen(records)).toBe(1)
    const second = collector()
    const res = hostB.open("t1::tab-1", SPEC, {}, second.sink)
    expect(res).toMatchObject({ alive: true, created: false, respawned: true })
    expect(Buffer.from(res.replay, "base64").toString("utf8")).toContain("before-restart")

    hostB.write("t1::tab-1", "after-restart\n")
    await until(() => dataText(second.frames).includes("after-restart"))
  })
})

describe("kill()", () => {
  test("leaves no frozen record once the child has actually exited", async () => {
    const dir = makeFreezeDir()
    const host = makeHost({ freeze: fileFreezeSink(dir) })
    const { frames, sink } = collector()
    host.open("t1::tab1", SPEC, {}, sink)
    host.write("t1::tab1", "written-before-close\n")
    await until(() => dataText(frames).includes("written-before-close"))
    await until(() => loadFrozenSessions(dir).length === 1)

    await host.kill("t1::tab1")

    expect(loadFrozenSessions(dir)).toEqual([])
  })
})

describe("evict()", () => {
  test("freezes an unattached session, ends it as restored (not exited), and the next open resumes it", async () => {
    const dir = makeFreezeDir()
    const ends: string[] = []
    const host = makeHost({ freeze: fileFreezeSink(dir), onSessionExit: (info) => ends.push(info.key) })
    const token = {}
    const first = collector()
    host.open("t1::tab-1", SPEC, token, first.sink)
    host.write("t1::tab-1", "before-evict\n")
    await until(() => dataText(first.frames).includes("before-evict"))
    const generation = host.list()[0]?.generation as string

    expect(host.evict("t1::tab-1", generation)).toEqual({ evicted: false, reason: "attached" })
    host.detach("t1::tab-1", token)
    expect(host.evict("t1::tab-1", "stale")).toEqual({ evicted: false, reason: "generation-mismatch" })
    expect(host.evict("t1::tab-1", generation)).toEqual({ evicted: true })
    await until(() => host.liveCount() === 0)

    expect(host.list()[0]).toMatchObject({ alive: false, restored: true, evicted: true, exit: null })
    expect(ends).toEqual([])
    expect(loadFrozenSessions(dir).map((r) => r.key)).toEqual(["t1::tab-1"])

    const second = collector()
    const res = host.open("t1::tab-1", SPEC, {}, second.sink)
    expect(res).toMatchObject({ alive: true, created: false, respawned: true })
    expect(Buffer.from(res.replay, "base64").toString("utf8")).toContain("before-evict")
    expect(host.list()[0]?.evicted).toBeUndefined()
  })
})
