import { type ChildProcess, spawn } from "node:child_process"
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client"
import {
  HANDOFF_FAILED,
  HANDOFF_UNSUPPORTED,
  type PtyDataEventPayload,
  type PtyOpenResult,
} from "@sma1lboy/rove-daemon/daemon/protocol"
import type { PtyChild, PtyDriver, PtyExit } from "@sma1lboy/rove-daemon/daemon/pty-driver"
import { startPtyHostServer } from "@sma1lboy/rove-daemon/daemon/pty-server"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

const HOST = join(import.meta.dirname, "fixtures", "pty-handoff-host.ts")
const LOOP = 'while :; do if read -t 1 l; then eval "$l"; fi; echo tick; done'

let dir: string
let socketPath: string
let pidPath: string
let savedHome: string | undefined
const hosts: ChildProcess[] = []
const clients: RoveDaemonClient[] = []
const pids: number[] = []

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rove-handoff-"))
  socketPath = join(dir, "pty.sock")
  pidPath = join(dir, "pty.pid")
  savedHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = dir
})

afterEach(() => {
  for (const client of clients.splice(0)) client.close()
  for (const pid of pids.splice(0)) kill(pid, "SIGKILL")
  try {
    kill(Number(readFileSync(pidPath, "utf8")), "SIGKILL")
  } catch {}
  for (const host of hosts.splice(0)) host.kill("SIGKILL")
  if (savedHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = savedHome
  rmSync(dir, { recursive: true, force: true })
})

function kill(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(pid, signal)
  } catch {}
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function until<T>(probe: () => T | Promise<T>, what: string, ms = 10_000): Promise<NonNullable<T>> {
  const deadline = Date.now() + ms
  for (;;) {
    const value = await probe()
    if (value) return value
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

async function bootHost(env: Record<string, string> = {}): Promise<ChildProcess> {
  const host = spawn(process.env.ROVE_TEST_BUN ?? "bun", [HOST, socketPath, pidPath, join(dir, "frozen")], {
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, ROVE_HOME_DIR: dir, ...env },
  })
  hosts.push(host)
  let log = ""
  host.stdout?.on("data", (d) => {
    log += d
  })
  host.stderr?.on("data", (d) => {
    log += d
  })
  await until(() => log.includes("ready"), `host boot: ${log}`)
  return host
}

async function connect(): Promise<{ client: RoveDaemonClient; output: () => string }> {
  const client = new RoveDaemonClient(socketPath)
  await client.connect()
  clients.push(client)
  let text = ""
  client.on("pty.data", (frame) => {
    text += Buffer.from((frame.payload as PtyDataEventPayload).data, "base64").toString("utf8")
  })
  return { client, output: () => text }
}

async function openLoop(client: RoveDaemonClient, key: string, extra: object = {}): Promise<PtyOpenResult> {
  const open = await client.request<PtyOpenResult>("pty.open", {
    key,
    cwd: dir,
    command: ["bash", "-c", LOOP],
    cols: 80,
    rows: 24,
    ...extra,
  })
  if (open.pid) pids.push(open.pid)
  return open
}

const exitOf = (host: ChildProcess): Promise<number | null> =>
  host.exitCode !== null ? Promise.resolve(host.exitCode) : new Promise((resolve) => host.once("exit", resolve))

describe.skipIf(process.platform === "win32")("pty host live handoff", () => {
  it("moves a running session to a new host without touching its child", async () => {
    const oldHost = await bootHost()
    const first = await connect()
    const opened = await openLoop(first.client, "t1::tab-1")
    const childPid = opened.pid as number
    await until(() => first.output().includes("tick"), "first output")

    const result = await first.client.request<{ pid: number; sessions: number }>("pty.handoff")
    expect(result.sessions).toBe(1)
    expect(result.pid).not.toBe(oldHost.pid)
    expect(await exitOf(oldHost)).toBe(0)
    expect(alive(childPid)).toBe(true)
    expect(Number(readFileSync(pidPath, "utf8"))).toBe(result.pid)
    expect(readdirSync(dir).some((name) => name.includes("handoff"))).toBe(false)

    const second = await connect()
    const hello = await second.client.request<{ pid: number }>("hello")
    expect(hello.pid).toBe(result.pid)
    const before = await second.client.request<{ offset: number }>("pty.peek", { key: "t1::tab-1" })
    const reopened = await openLoop(second.client, "t1::tab-1", { sinceOffset: before.offset, sincePid: childPid })
    expect(reopened).toMatchObject({ alive: true, pid: childPid, created: false, sinceValid: true })
    await until(() => second.output().includes("tick"), "output on the new host")

    await second.client.request("pty.resize", { key: "t1::tab-1", cols: 101, rows: 33 })
    await new Promise((resolve) => setTimeout(resolve, 300))
    await second.client.request("pty.write", { key: "t1::tab-1", data: "echo got-$((40+2)); stty size\n" })
    await until(() => second.output().includes("got-42") && second.output().includes("33 101"), "input + resize")

    const exited = new Promise((resolve) => second.client.on("pty.exit", (frame) => resolve(frame.payload)))
    await second.client.request("pty.write", { key: "t1::tab-1", data: "exit 7\n" })
    expect(await exited).toMatchObject({ key: "t1::tab-1", pid: childPid })
    const list = await second.client.request<{ sessions: { key: string; alive: boolean }[] }>("pty.list")
    expect(list.sessions.find((s) => s.key === "t1::tab-1")?.alive).toBe(false)
  }, 30_000)

  it("keeps serving when the successor fails before commit", async () => {
    const oldHost = await bootHost({ ROVE_TEST_FAIL_SUCCESSOR: "1" })
    const { client, output } = await connect()
    const opened = await openLoop(client, "t2::tab-1")
    await until(() => output().includes("tick"), "first output")

    const failure = await client.request("pty.handoff").catch((err: Error) => err)
    expect(failure).toBeInstanceOf(Error)
    expect((failure as Error).name).toBe(HANDOFF_FAILED)
    expect(oldHost.exitCode).toBeNull()
    expect((await client.request<{ pid: number }>("hello")).pid).toBe(oldHost.pid)

    await client.request("pty.write", { key: "t2::tab-1", data: "echo still-$((6*7))\n" })
    await until(() => output().includes("still-42"), "old host still serving")
    expect(alive(opened.pid as number)).toBe(true)
    await client.request("pty.open", { key: "t2::tab-2", cwd: dir, command: ["true"] })
  }, 30_000)

  it("hands off more sessions than one SCM_RIGHTS message carries", async () => {
    await bootHost()
    const { client } = await connect()
    const keys = Array.from({ length: 70 }, (_, i) => `t3::tab-${i}`)
    const opened = await Promise.all(keys.map((key) => openLoop(client, key)))
    const result = await client.request<{ pid: number; sessions: number }>("pty.handoff")
    expect(result.sessions).toBe(70)
    const next = await connect()
    const { sessions } = await next.client.request<{ sessions: { key: string; pid: number; alive: boolean }[] }>(
      "pty.list",
    )
    expect(sessions.filter((s) => s.alive).map((s) => s.pid)).toEqual(
      expect.arrayContaining(opened.map((o) => o.pid as number)),
    )
    for (const open of opened) expect(alive(open.pid as number)).toBe(true)
    const victim = opened[0]?.pid as number
    expect(await next.client.request("pty.kill", { key: "t3::tab-0", wait: true })).toMatchObject({ ended: true })
    await until(() => !alive(victim), "killed child to end")
  }, 60_000)
})

class FakeChild {
  static nextPid = 3000
  readonly pid = FakeChild.nextPid++
  private settle!: (exit: PtyExit) => void
  readonly exited = new Promise<PtyExit>((resolve) => {
    this.settle = resolve
  })
  write(): void {}
  resize(): void {}
  close(): void {}
  kill(signal: NodeJS.Signals): void {
    this.settle({ code: null, signal })
  }
}

describe("pty.handoff refusals", () => {
  it("answers HANDOFF_UNSUPPORTED when the host has no successor command or the driver hides its fds", async () => {
    const fakeDriver: PtyDriver = () => new FakeChild() as unknown as PtyChild
    for (const handoffCommand of [undefined, () => ["true"]]) {
      const server = await startPtyHostServer({
        socketPath,
        pidPath,
        freezeDir: join(dir, "frozen"),
        driver: fakeDriver,
        ...(handoffCommand ? { handoffCommand } : {}),
      })
      const client = new RoveDaemonClient(socketPath)
      await client.connect()
      clients.push(client)
      await client.request("pty.open", { key: "t4::tab-1", cwd: dir, command: ["x"] })
      const err = await client.request("pty.handoff").catch((e: Error) => e)
      expect((err as Error).name).toBe(HANDOFF_UNSUPPORTED)
      const list = await client.request<{ sessions: { alive: boolean }[] }>("pty.list")
      expect(list.sessions[0]?.alive).toBe(true)
      client.close()
      await server.close()
    }
  })
})
