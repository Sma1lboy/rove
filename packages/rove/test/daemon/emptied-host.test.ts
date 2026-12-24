import { type ChildProcess, spawn } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { listObservedPtyHost } from "@sma1lboy/rove-daemon/daemon/activity/activity-observer-io.ts"
import { defaultPtyHostPidPath, defaultPtyHostSocketPath } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { nodePtyDriver } from "@sma1lboy/rove-daemon/daemon/pty/pty-driver.ts"
import { startPtyHostServer } from "@sma1lboy/rove-daemon/daemon/pty/pty-server.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

let home: string
const undo: Array<() => unknown> = []

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-empty-"))
  vi.stubEnv("ROVE_HOME_DIR", home)
})
afterEach(async () => {
  vi.useRealTimers()
  for (const step of undo.splice(0).reverse()) await step()
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true, maxRetries: 5 })
})

const kill = (pid: number) => {
  try {
    process.kill(pid, "SIGKILL")
  } catch {}
}

it("a host that suddenly has no sessions is not believed for 5 seconds, one session of several at once", async () => {
  const socketPath = defaultPtyHostSocketPath(home)
  const host = await startPtyHostServer({
    socketPath,
    pidPath: defaultPtyHostPidPath(home),
    freezeDir: join(home, "freeze"),
    driver: await nodePtyDriver(undefined, async () => "test child only"),
    idleExitMs: 60_000,
  })
  undo.push(() => host.close())
  const pty = new RoveDaemonClient(socketPath)
  await pty.connect()
  undo.push(() => pty.close())
  const keys = async () => (await listObservedPtyHost(home))?.sessions.map((s) => s.key)
  expect(await keys()).toEqual([])
  const command = [process.execPath, "-e", "process.stdin.resume()"]
  await pty.request("pty.open", { key: "T::tab-1", cwd: home, command })
  await pty.request("pty.open", { key: "T::tab-2", cwd: home, command })
  expect(await keys()).toEqual(["T::tab-1", "T::tab-2"])
  await pty.request("pty.kill", { key: "T::tab-1", wait: true })
  expect(await keys()).toEqual(["T::tab-2"])
  await pty.request("pty.kill", { key: "T::tab-2", wait: true })
  expect(await keys()).toBeUndefined()
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 5_001 })
  expect(await keys()).toEqual([])
})

it.skipIf(process.platform === "win32")(
  "a client that was already connected is never told the sessions are gone while they move",
  async () => {
    const [socketPath, pidPath] = [join(home, "pty.sock"), join(home, "pty.pid")]
    const fixture = join(import.meta.dirname, "fixtures", "pty-handoff-host.ts")
    const child: ChildProcess = spawn(
      process.env.ROVE_TEST_BUN ?? "bun",
      [fixture, socketPath, pidPath, join(home, "f")],
      { stdio: ["ignore", "pipe", "inherit"], env: { ...process.env } },
    )
    undo.push(() => kill(Number(readFileSync(pidPath, "utf8"))))
    await new Promise<void>((resolve) => child.stdout?.on("data", (d) => String(d).includes("ready") && resolve()))
    const [mover, watcher] = [new RoveDaemonClient(socketPath), new RoveDaemonClient(socketPath)]
    await Promise.all([mover.connect(), watcher.connect()])
    undo.push(
      () => mover.close(),
      () => watcher.close(),
    )
    const { pid } = await mover.request<{ pid: number }>("pty.open", { key: "T::tab-1", cwd: home, command: ["cat"] })
    undo.push(() => kill(pid))
    let gone = false
    watcher.onLifecycle("close", () => {
      gone = true
    })
    const counts = new Set<number>()
    const watching = (async () => {
      while (!gone) {
        const listed = await watcher.request<{ sessions: unknown[] }>("pty.list").catch(() => null)
        if (listed) counts.add(listed.sessions.length)
      }
    })()
    await mover.request("pty.handoff")
    await watching
    expect([...counts]).toEqual([1])
  },
  30_000,
)
