import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { type PtyHostServer, startPtyHostServer } from "@sma1lboy/rove-daemon/daemon/pty/pty-server.ts"
import { HostedTaskPty } from "../../src/tui/panes/terminal/pty-hosted.ts"

const dir = mkdtempSync(join(tmpdir(), "rove-pty-hosted-"))
let server: PtyHostServer

beforeAll(async () => {
  process.env.ROVE_PTY_SOCKET_PATH = join(dir, "pty.sock")
  process.env.ROVE_PTY_PID_PATH = join(dir, "pty.pid")
  server = await startPtyHostServer({
    socketPath: process.env.ROVE_PTY_SOCKET_PATH,
    pidPath: process.env.ROVE_PTY_PID_PATH,
    idleExitMs: 60_000,
  })
})

afterAll(async () => {
  await server.close()
  Reflect.deleteProperty(process.env, "ROVE_PTY_SOCKET_PATH")
  Reflect.deleteProperty(process.env, "ROVE_PTY_PID_PATH")
})

function text(pty: HostedTaskPty): string {
  return pty
    .capture()
    .map((row) => row.map((c) => c.text).join(""))
    .join("\n")
}

class DelayedRepaintPty extends HostedTaskPty {
  readonly repaintWaits: number[] = []
  readonly resizeTimes: number[] = []
  repaintObservedAt: number | null = null

  protected override sendResize(cols: number, rows: number): void {
    this.resizeTimes.push(Date.now())
    super.sendResize(cols, rows)
  }

  protected override nextDataOrTimeout(ms: number): Promise<void> {
    this.repaintWaits.push(ms)
    return new Promise((resolve) => {
      setTimeout(() => {
        this.repaintObservedAt = Date.now()
        resolve()
      }, 300)
    })
  }
}

async function until(cond: () => boolean, label: string, ms = 5000): Promise<void> {
  const start = Date.now()
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error(`timeout: ${label}`)
    await new Promise((r) => setTimeout(r, 30))
  }
}

async function sessionGone(key: string): Promise<void> {
  const client = new RoveDaemonClient(process.env.ROVE_PTY_SOCKET_PATH as string)
  await client.connect()
  try {
    const deadline = Date.now() + 5000
    let keys = ["(not polled)"]
    while (Date.now() < deadline) {
      const { sessions } = await client.request<{ sessions: ReadonlyArray<{ key: string }> }>("pty.list")
      keys = sessions.map((session) => session.key)
      if (!keys.includes(key)) return
      await new Promise((r) => setTimeout(r, 30))
    }
    throw new Error(`timeout: host still lists ${key} (${keys.join(", ")})`)
  } finally {
    client.close()
  }
}

function settledOn(pty: HostedTaskPty, marker: string): boolean {
  const rows = text(pty).trimEnd().split("\n")
  return rows[rows.length - 1]?.trimEnd() === marker && pty.captureCursor()?.x === 0
}

const OPTS = { cwd: dir, command: ["/bin/cat"], cols: 60, rows: 12 }

describe("HostedTaskPty over a real pty-host socket", () => {
  test("a second host refuses to replace a live host socket", async () => {
    const socketPath = join(dir, "singleton.sock")
    const pidPath = join(dir, "singleton.pid")
    const first = await startPtyHostServer({ socketPath, pidPath, idleExitMs: 60_000 })
    const secondAttempt = startPtyHostServer({ socketPath, pidPath, idleExitMs: 60_000 })
    try {
      await expect(secondAttempt).rejects.toThrow()

      const client = new RoveDaemonClient(socketPath)
      try {
        await client.connect()
        const hello = await client.request<{ pid: number }>("hello", {})
        expect(hello.pid).toBe(process.pid)
      } finally {
        client.close()
      }
    } finally {
      const second = await secondAttempt.catch(() => null)
      await second?.close()
      await first.close()
    }
  })

  test("killing a terminal before its host opens ends the parked session it was replacing", async () => {
    const a = new HostedTaskPty({ taskId: "smoke::early-kill", ...OPTS })
    a.write("parked-line\n")
    await until(() => settledOn(a, "parked-line"), "session to park")
    a.detach()
    const b = new HostedTaskPty({ taskId: "smoke::early-kill", ...OPTS })
    b.kill()
    await sessionGone("smoke::early-kill")
  })

  test("detach survives, reattach replays, kill ends the child", async () => {
    const a = new HostedTaskPty({ taskId: "smoke::t1", ...OPTS })
    a.write("\x1b[0mpersist-me\n")
    await until(() => settledOn(a, "persist-me"), "first attach parsed cat's output")

    a.detach()
    expect(a.killed).toBe(true)

    const b = new HostedTaskPty({ taskId: "smoke::t1", ...OPTS })
    await until(() => settledOn(b, "persist-me"), "reattach replays scrollback")
    expect(b.lastOutputAtMs()).toBeNull()
    b.write("after-reattach\n")
    await until(() => text(b).includes("after-reattach"), "reattached session interactive")
    expect(b.lastOutputAtMs()).not.toBeNull()

    b.kill()
    await sessionGone("smoke::t1")
    const c = new HostedTaskPty({
      taskId: "smoke::t1",
      cwd: dir,
      command: ["/bin/sh", "-c", "echo fresh; sleep 30"],
      cols: 60,
      rows: 12,
    })
    await until(() => text(c).includes("fresh") && !text(c).includes("persist-me"), "fresh session after kill")
    c.kill()
  })

  test("kill() + immediate same-key reopen survives the old child's exit frame", async () => {
    const a = new HostedTaskPty({ taskId: "smoke::t7", ...OPTS })
    a.write("old-file\n")
    await until(() => text(a).includes("old-file"), "first session streams")
    a.kill()
    const b = new HostedTaskPty({
      taskId: "smoke::t7",
      cwd: dir,
      command: ["/bin/sh", "-c", "echo new-file; sleep 30"],
      cols: 60,
      rows: 12,
    })
    await until(() => text(b).includes("new-file"), "respawned session streams")
    await new Promise((r) => setTimeout(r, 300))
    expect(b.killed).toBe(false)
    expect(b.deadOnAttach).toBe(false)
    b.kill()
  })

  test("same-size reattach to a live session forces a repaint wiggle (SIGWINCH)", async () => {
    const cmd = [
      "/bin/sh",
      "-c",
      'cur=$(stty size); trap \'new=$(stty size); if [ "$new" != "$cur" ]; then cur=$new; echo REPAINT; fi\' WINCH; echo ready; while :; do sleep 0.1; done',
    ]
    const a = new HostedTaskPty({ taskId: "smoke::t3", cwd: dir, command: cmd, cols: 60, rows: 12 })
    await until(() => text(a).includes("ready"), "first attach sees output")
    expect(text(a).includes("REPAINT")).toBe(false)
    a.detach()

    const b = new HostedTaskPty({ taskId: "smoke::t3", cwd: dir, command: cmd, cols: 60, rows: 12 })
    await until(() => text(b).includes("REPAINT"), "same-size reattach wiggles a SIGWINCH out of the child")
    expect(b.deadOnAttach).toBe(false)
    b.kill()
  })

  test("an actively-streaming reattach keeps a real gap between the wiggle's resizes", async () => {
    const cmd = ["/bin/sh", "-c", "echo ready; while :; do echo tick; sleep 0.02; done"]
    const a = new HostedTaskPty({ taskId: "smoke::t3-stream", cwd: dir, command: cmd, cols: 60, rows: 12 })
    await until(() => text(a).includes("ready"), "streaming session starts")
    a.detach()

    class ResizeTimesPty extends HostedTaskPty {
      readonly resizeTimes: number[] = []
      protected override sendResize(cols: number, rows: number): void {
        this.resizeTimes.push(Date.now())
        super.sendResize(cols, rows)
      }
    }
    const b = new ResizeTimesPty({ taskId: "smoke::t3-stream", cwd: dir, command: cmd, cols: 60, rows: 12 })
    await until(() => b.resizeTimes.length === 2, "wiggle restores the size")
    expect(b.resizeTimes[1]! - b.resizeTimes[0]!).toBeGreaterThanOrEqual(140)
    b.kill()
  })

  test("waits 500ms for a delayed repaint before restoring the reattach size", async () => {
    const a = new HostedTaskPty({ taskId: "smoke::t3-delayed", ...OPTS })
    a.write("ready\n")
    await until(() => text(a).includes("ready"), "first delayed-repaint attach sees output")
    a.detach()

    const b = new DelayedRepaintPty({ taskId: "smoke::t3-delayed", ...OPTS })
    await until(() => b.resizeTimes.length === 2, "delayed repaint settles before the size restore")
    expect(b.repaintWaits).toEqual([500])
    const repaintObservedAt = b.repaintObservedAt
    expect(repaintObservedAt).not.toBeNull()
    expect(b.resizeTimes[1]).toBeGreaterThanOrEqual(repaintObservedAt!)
    b.kill()
  })

  test("a second viewer on the same key doesn't steal the stream, and its detach doesn't starve the first", async () => {
    const OPTS6 = { cwd: dir, command: ["/bin/cat"], cols: 60, rows: 12 }
    const a = new HostedTaskPty({ taskId: "smoke::t6", ...OPTS6 })
    a.write("first\n")
    await until(() => text(a).includes("first"), "A streams")

    const b = new HostedTaskPty({ taskId: "smoke::t6", ...OPTS6 })
    await until(() => text(b).includes("first"), "B replays the ring buffer")
    b.write("both-see-this\n")
    await until(() => text(b).includes("both-see-this"), "B streams")
    await until(() => text(a).includes("both-see-this"), "A KEEPS streaming after B attached")

    b.detach()
    a.write("after-b-detach\n")
    await until(() => text(a).includes("after-b-detach"), "A still streams after B detached")
    a.kill()
  })

  test("attaching to an already-exited session flags deadOnAttach", async () => {
    const a = new HostedTaskPty({
      taskId: "smoke::t4",
      cwd: dir,
      command: ["/bin/sh", "-c", "echo bye"],
      cols: 60,
      rows: 12,
    })
    await until(() => a.killed, "self-exited child marks the handle dead")
    expect(a.deadOnAttach).toBe(false)

    const b = new HostedTaskPty({
      taskId: "smoke::t4",
      cwd: dir,
      command: ["/bin/sh", "-c", "echo bye"],
      cols: 60,
      rows: 12,
    })
    await until(() => b.killed, "corpse reattach marks the handle dead")
    expect(b.deadOnAttach).toBe(true)
    b.kill()

    const c = new HostedTaskPty({
      taskId: "smoke::t5",
      cwd: dir,
      command: ["/nonexistent-rove-binary"],
      cols: 60,
      rows: 12,
    })
    await until(() => c.killed, "failed spawn marks the handle dead")
    expect(c.deadOnAttach).toBe(false)
    c.kill()
  })

  test("park + wake restores the exact screen: serialize at park, only the delta replayed", async () => {
    const key = "smoke::park1"
    const OPTS_P = { cwd: dir, command: ["/bin/cat"], cols: 60, rows: 12, scrollback: 200 }
    const parkee = new HostedTaskPty({ taskId: key, ...OPTS_P })
    const oracle = new HostedTaskPty({ taskId: key, ...OPTS_P })
    const prePark = Array.from({ length: 60 }, (_, i) => `\x1b[3${(i % 6) + 1}mpre-park line ${i}\x1b[0m\n`)
    parkee.write(`${prePark.join("")}\x1b[0mPRE-PARK-END\n`)
    await until(() => settledOn(parkee, "PRE-PARK-END"), "parkee parsed pre-park content")
    await until(() => settledOn(oracle, "PRE-PARK-END"), "oracle parsed pre-park content")

    const screen = parkee.capturePark()
    expect(screen).not.toBeNull()
    parkee.detach()

    oracle.write("while-parked output\n")
    oracle.write("\x1b[0mWAKE-MARKER\n")
    await until(() => settledOn(oracle, "WAKE-MARKER"), "oracle parsed while-parked output")

    const woken = new HostedTaskPty({ taskId: key, ...OPTS_P, restore: screen ?? undefined })
    await until(() => settledOn(woken, "WAKE-MARKER"), "woken handle parsed the while-parked delta")
    expect(text(woken)).toBe(text(oracle))
    expect(text(woken)).toContain("pre-park line 0")
    expect(woken.captureCursor()).toEqual(oracle.captureCursor())
    woken.write("interactive-after-wake\n")
    await until(() => text(woken).includes("interactive-after-wake"), "woken session stays interactive")
    oracle.kill()
  })

  test("a stale park state (respawned key) degrades to the full replay, losing nothing", async () => {
    const key = "smoke::park2"
    const OPTS_P = { cwd: dir, command: ["/bin/cat"], cols: 60, rows: 12, scrollback: 200 }
    const a = new HostedTaskPty({ taskId: key, ...OPTS_P })
    a.write("first-incarnation\n")
    await until(() => text(a).includes("first-incarnation"), "first incarnation streams")
    const stale = a.capturePark()
    expect(stale).not.toBeNull()
    a.kill()
    await sessionGone(key)

    const b = new HostedTaskPty({ taskId: key, ...OPTS_P, restore: stale ?? undefined })
    b.write("second-incarnation\n")
    await until(() => text(b).includes("second-incarnation"), "respawned session streams")
    expect(text(b)).not.toContain("first-incarnation")
    b.kill()
  })

  test("kill() on a self-exited session forgets the host record — reopen spawns fresh", async () => {
    const a = new HostedTaskPty({
      taskId: "smoke::t2",
      cwd: dir,
      command: ["/bin/sh", "-c", "echo engine-died"],
      cols: 60,
      rows: 12,
    })
    await until(() => a.killed, "self-exited child marks the handle dead")
    a.kill()

    const b = new HostedTaskPty({
      taskId: "smoke::t2",
      cwd: dir,
      command: ["/bin/sh", "-c", "echo fresh-shell; sleep 30"],
      cols: 60,
      rows: 12,
    })
    await until(() => text(b).includes("fresh-shell"), "reopen after dead-handle kill spawns the new command")
    expect(b.killed).toBe(false)
    b.kill()
  })
})
