import { type ChildProcess, spawn } from "node:child_process"
import { once } from "node:events"
import { existsSync } from "node:fs"
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { isProcessAlive, stopDaemonProcess } from "@sma1lboy/rove-daemon/daemon/runtime/lifecycle.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const BUN = process.env.ROVE_TEST_BUN ?? "bun"
const CLI = fileURLToPath(new URL("../../src/cli/index.ts", import.meta.url))

let home: string
let socketPath: string
const children: ChildProcess[] = []

function env(): NodeJS.ProcessEnv {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("ROVE_")))
  return {
    ...clean,
    HOME: home,
    SHELL: "/bin/sh",
    ROVE_HOME_DIR: home,
    ROVE_DAEMON_SOCKET_PATH: socketPath,
    ROVE_PTY_SOCKET_PATH: join(home, "p.sock"),
    XDG_CONFIG_HOME: join(home, ".config"),
  }
}

function run(...args: string[]) {
  const child = spawn(BUN, [CLI, ...args], { stdio: ["ignore", "pipe", "pipe"], env: env() })
  children.push(child)
  let output = ""
  child.stdout?.on("data", (data) => {
    output += data
  })
  child.stderr?.on("data", (data) => {
    output += data
  })
  return { child, output: () => output, exited: once(child, "exit").then(([code]) => code as number | null) }
}

async function boot() {
  const daemon = run("daemon", "start")
  await vi.waitFor(() => expect(daemon.output()).toContain("listening on"), { timeout: 30_000, interval: 50 })
  return daemon
}

async function seedRoutine(name: string, body: Record<string, unknown>): Promise<void> {
  const at = new Date().toISOString()
  const routine = {
    id: name,
    name,
    prompt: "",
    enabled: true,
    missedRunGraceMinutes: 60,
    eventTriggers: [{ kind: "local", name: "go" }],
    createdAt: at,
    updatedAt: at,
    ...body,
  }
  await mkdir(join(home, ".rove"), { recursive: true })
  await writeFile(
    join(home, ".rove", "automations.json"),
    JSON.stringify({ version: 1, automations: [routine], runs: [] }),
  )
}

const recordedRuns = async () =>
  JSON.parse(await readFile(join(home, ".rove", "automations.json"), "utf8")).runs as {
    status: string
    error?: string
  }[]

async function emit(): Promise<void> {
  const client = new RoveDaemonClient(socketPath)
  void client.request("automation.emitEvent", { event: "go" }).catch(() => {})
  await vi.waitFor(() => expect(existsSync(join(home, "entered"))).toBe(true), { timeout: 15_000, interval: 25 })
}

beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), "rove-stop-")))
  socketPath = join(home, "d.sock")
  const wrapper = join(home, "rove-api")
  await writeFile(wrapper, `#!/bin/sh\nexec '${BUN}' '${CLI}' api "$@"\n`)
  await chmod(wrapper, 0o755)
})

afterEach(async () => {
  for (const child of children.splice(0)) {
    if (child.exitCode !== null || child.signalCode !== null) continue
    const exited = once(child, "exit")
    child.kill("SIGKILL")
    await exited
  }
  await rm(home, { recursive: true, force: true })
})

it("stops while a precheck is waiting for `rove api`, records the run as cut off, and a new daemon can start", async () => {
  await seedRoutine("check", {
    prompt: "work",
    precheck: {
      command: `touch '${home}/entered'; while :; do '${home}/rove-api' list >/dev/null 2>&1; sleep 0.1; done`,
      timeoutSeconds: 600,
    },
  })
  const daemon = await boot()
  const host = run("pty-host")
  const ptySocket = join(home, "p.sock")
  await vi.waitFor(() => expect(existsSync(ptySocket)).toBe(true), { timeout: 15_000, interval: 50 })
  const pty = new RoveDaemonClient(ptySocket)
  const session = await pty.request<{ pid: number }>("pty.open", {
    key: "t::tab-1",
    cwd: home,
    command: ["sleep", "300"],
    cols: 80,
    rows: 24,
  })
  await emit()

  const startedAt = Date.now()
  const stop = run("daemon", "stop")
  expect(await stop.exited).toBe(0)
  const tookMs = Date.now() - startedAt

  expect(isProcessAlive(daemon.child.pid as number)).toBe(false)
  expect(stop.output()).toContain("rove daemon: stopped")
  expect(tookMs).toBeLessThan(6_000)
  expect(await recordedRuns()).toMatchObject([
    { status: "skipped_cancelled", error: expect.stringContaining("cut off") },
  ])

  expect(isProcessAlive(host.child.pid as number)).toBe(true)
  expect(isProcessAlive(session.pid)).toBe(true)
  await pty.request("pty.kill", { key: "t::tab-1", wait: true })
  pty.close()

  const next = await boot()
  expect(await run("daemon", "stop").exited).toBe(0)
  expect(isProcessAlive(next.child.pid as number)).toBe(false)
}, 90_000)

it("ends a frozen daemon that has already lost its socket and pid file", async () => {
  const daemon = await boot()
  daemon.child.kill("SIGSTOP")
  await rm(socketPath, { force: true })
  await rm(join(home, ".rove", "daemon.pid"), { force: true })

  const stop = run("daemon", "stop")
  expect(await stop.exited).toBe(0)
  expect(stop.output()).toContain("was killed")
  expect(isProcessAlive(daemon.child.pid as number)).toBe(false)
}, 60_000)

it("leaves an unrelated process alone when a stale pid file names it, and says at once that no daemon is running", async () => {
  const unrelated = spawn("sleep", ["60"], { stdio: "ignore" })
  children.push(unrelated)
  const pidPath = join(home, ".rove", "daemon.pid")
  await mkdir(join(home, ".rove"), { recursive: true })
  await writeFile(pidPath, `${unrelated.pid}\n`)

  const startedAt = Date.now()
  const stop = run("daemon", "stop")
  expect(await stop.exited).toBe(0)

  expect(stop.output()).toContain("no daemon running")
  expect(Date.now() - startedAt).toBeLessThan(5_000)
  expect(isProcessAlive(unrelated.pid as number)).toBe(true)
  expect(existsSync(pidPath)).toBe(false)
}, 30_000)

it("ends a frozen PTY host that no longer answers", async () => {
  const host = run("pty-host")
  const ptySocket = join(home, "p.sock")
  const pidPath = join(home, ".rove", "pty.pid")
  await vi.waitFor(() => expect(existsSync(ptySocket) && existsSync(pidPath)).toBe(true), {
    timeout: 15_000,
    interval: 50,
  })
  host.child.kill("SIGSTOP")

  const result = await stopDaemonProcess(ptySocket, pidPath, { force: true, homeDir: home })

  expect(result).toEqual({ pid: host.child.pid, method: "sigkill" })
  expect(isProcessAlive(host.child.pid as number)).toBe(false)
}, 60_000)

it("comes back after a crash when the old pid belongs to something else, with one daemon if two start at once", async () => {
  const crashed = await boot()
  crashed.child.kill("SIGKILL")
  await crashed.exited
  const unrelated = spawn("sleep", ["60"], { stdio: "ignore" })
  children.push(unrelated)
  await writeFile(join(home, ".rove", "daemon.owner"), `${unrelated.pid}:${socketPath}\n`)
  await writeFile(join(home, ".rove", "daemon.pid"), `${unrelated.pid}\n`)

  const starts = [run("daemon", "start"), run("daemon", "start")]
  const loser = await Promise.race(starts.map((start) => start.exited.then(() => start)))
  const winner = starts.find((start) => start !== loser) as (typeof starts)[number]
  await vi.waitFor(() => expect(winner.output()).toContain("listening on"), { timeout: 30_000, interval: 50 })

  expect(loser.child.exitCode).toBe(1)
  expect(loser.output()).not.toContain("listening on")
  expect(winner.child.exitCode).toBeNull()
  expect(isProcessAlive(unrelated.pid as number)).toBe(true)
  expect(await readFile(join(home, ".rove", "daemon.owner"), "utf8")).toBe(`${winner.child.pid}:${socketPath}\n`)
}, 60_000)
