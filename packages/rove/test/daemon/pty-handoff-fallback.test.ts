import { type ChildProcess, spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { PtyDataEventPayload, PtyOpenResult } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

const HOST = join(import.meta.dirname, "fixtures", "pty-handoff-host.ts")
const COUNTER = 'i=0; while :; do i=$((i+1)); echo "n$i."; sleep 0.02; done'
const LOOP = 'while IFS= read -r l; do eval "$l"; done'

let dir: string
let socketPath: string
let pidPath: string
let host: ChildProcess
const clients: RoveDaemonClient[] = []
const pids: number[] = []

const kill = (pid: number) => {
  try {
    process.kill(pid, "SIGKILL")
  } catch {}
}

async function until<T>(probe: () => T | Promise<T>, what: string, ms = 10_000): Promise<void> {
  const deadline = Date.now() + ms
  while (!(await probe())) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

async function connect(): Promise<RoveDaemonClient> {
  const client = new RoveDaemonClient(socketPath)
  await client.connect()
  clients.push(client)
  return client
}

async function open(client: RoveDaemonClient, key: string, script: string): Promise<number> {
  const command = ["bash", "-c", script]
  const { pid } = await client.request<PtyOpenResult>("pty.open", { key, cwd: dir, command, cols: 80, rows: 24 })
  pids.push(pid as number)
  return pid as number
}

async function openFiles(client: RoveDaemonClient, name: string): Promise<string[]> {
  const list = join(dir, name)
  await open(client, `f::${name}`, `ls /dev/fd > ${list}.part; mv ${list}.part ${list}`)
  await until(() => existsSync(list), "the open files")
  await client.request("pty.kill", { key: `f::${name}`, wait: true })
  return readFileSync(list, "utf8").trim().split("\n")
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "rove-fallback-"))
  socketPath = join(dir, "pty.sock")
  pidPath = join(dir, "pty.pid")
  host = spawn(process.env.ROVE_TEST_BUN ?? "bun", [HOST, socketPath, pidPath, join(dir, "frozen")], {
    stdio: "ignore",
    env: { ...process.env, ROVE_HOME_DIR: dir },
  })
  await until(() => existsSync(pidPath), "host boot")
})

afterEach(() => {
  for (const client of clients.splice(0)) client.close()
  if (existsSync(pidPath)) kill(Number(readFileSync(pidPath, "utf8")))
  host.kill("SIGKILL")
  for (const pid of pids.splice(0)) kill(pid)
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
})

describe.skipIf(process.platform === "win32")("pty host handoff that fails after the sessions were passed on", () => {
  it.each(["error", "exit", "stall", "bound"])(
    "%s: the old host keeps every session",
    async (how) => {
      const client = await connect()
      let seen = ""
      client.on("pty.data", (frame) => {
        const { key, data } = frame.payload as PtyDataEventPayload
        if (key === "f::count") seen += Buffer.from(data, "base64").toString("utf8")
      })
      const counts = () => [...seen.matchAll(/n(\d+)\./g)].map((m) => Number(m[1]))
      await open(client, "f::count", COUNTER)
      const shell = await open(client, "f::shell", LOOP)
      const files = await openFiles(client, "before")
      const answers = async (via: RoveDaemonClient, name: string) => {
        const reply = join(dir, name)
        await until(() => existsSync(reply) && readFileSync(reply, "utf8").trim(), `${name} to be answered`)
        expect(Number(readFileSync(reply, "utf8"))).toBe(shell)
        expect(
          (await via.request<{ sessions: { alive: boolean }[] }>("pty.list")).sessions.map((s) => s.alive),
        ).toEqual([true, true])
      }
      const ask = (via: RoveDaemonClient, name: string) =>
        via.request("pty.write", { key: "f::shell", data: `echo $$ > ${join(dir, name)}\n` })
      await until(() => counts().length > 5, "output")

      writeFileSync(join(dir, "frozen.fail"), how)
      const failed = client.request("pty.handoff").catch((err: Error) => err)
      if (how === "stall") {
        await new Promise((resolve) => setTimeout(resolve, 1500))
        await ask(client, "meanwhile")
      }
      expect(await failed).toBeInstanceOf(Error)
      expect(host.exitCode).toBeNull()
      if (how === "stall") {
        await answers(client, "meanwhile")
        await new Promise((resolve) => setTimeout(resolve, 3000))
      }
      const mark = counts().length
      await until(() => counts().length > mark + 20, "more output")
      expect(counts()).toEqual(counts().map((_, i) => i + 1))

      const later = await connect()
      expect((await later.request<{ pid: number }>("hello")).pid).toBe(host.pid)
      expect(Number(readFileSync(pidPath, "utf8"))).toBe(host.pid)
      await ask(later, "afterwards")
      await answers(later, "afterwards")

      expect(await openFiles(later, "after")).toEqual(files)
      unlinkSync(join(dir, "frozen.fail"))
      const { pid } = await later.request<{ pid: number }>("pty.handoff")
      const next = await connect()
      expect((await next.request<{ pid: number }>("hello")).pid).toBe(pid)
      await ask(next, "moved")
      await answers(next, "moved")
      expect(await openFiles(next, "moved-files")).toEqual(files)
    },
    40_000,
  )

  it("delivers what was typed while a slow new host took over, before what the new host receives", async () => {
    const client = await connect()
    const sink = join(dir, "sink")
    await open(client, "f::sink", `stty raw -echo; echo up; cat > ${sink}`)
    await until(async () => {
      const { data } = await client.request<{ data: string }>("pty.peek", { key: "f::sink" })
      return Buffer.from(data, "base64").includes("up")
    }, "the reader")
    writeFileSync(join(dir, "frozen.fail"), "slow")
    const moved = client.request<{ pid: number }>("pty.handoff")
    await new Promise((resolve) => setTimeout(resolve, 1000))
    const long = Array.from({ length: 30_000 }, (_, i) => `line-${i};`).join("")
    for (const data of ["typed;", long])
      expect(await client.request("pty.write", { key: "f::sink", data })).toEqual({ written: true })
    const { pid } = await moved
    const next = await connect()
    expect((await next.request<{ pid: number }>("hello")).pid).toBe(pid)
    await next.request("pty.write", { key: "f::sink", data: "after;" })
    const whole = `typed;${long}after;`
    await until(() => existsSync(sink) && readFileSync(sink, "utf8").length >= whole.length, "everything typed")
    expect(readFileSync(sink, "utf8") === whole).toBe(true)
  }, 40_000)

  it.each(["slow", "stall"])(
    "%s: a session closed meanwhile stays closed",
    async (how) => {
      const client = await connect()
      const closed = await open(client, "f::closed", LOOP)
      await open(client, "f::kept", LOOP)
      writeFileSync(join(dir, "frozen.fail"), how)
      const handoff = client.request("pty.handoff").catch((err: Error) => err)
      await new Promise((resolve) => setTimeout(resolve, 1000))
      expect(await client.request("pty.kill", { key: "f::closed", wait: true })).toMatchObject({ ended: true })
      expect(() => process.kill(closed, 0)).toThrow()
      expect((await handoff) instanceof Error).toBe(how === "stall")
      const next = await connect()
      const keys = async () =>
        (await next.request<{ sessions: { key: string; alive: boolean }[] }>("pty.list")).sessions.map(
          ({ key, alive }) => `${key} ${alive}`,
        )
      await until(async () => (await keys()).length === 1, "the closed session to go")
      expect(await keys()).toEqual(["f::kept true"])
    },
    40_000,
  )

  it("keeps the first error and listens again once it can", async () => {
    const client = await connect()
    await open(client, "f::kept", LOOP)
    writeFileSync(join(dir, "frozen.fail"), "error")
    unlinkSync(pidPath)
    mkdirSync(pidPath)
    const failed = (await client.request("pty.handoff").catch((err: Error) => err)) as Error
    expect(failed.name).toBe("HANDOFF_FAILED")
    expect(failed.message).toContain("cannot take over")
    rmdirSync(pidPath)
    await until(() => existsSync(pidPath), "the host to listen again")
    const later = await connect()
    expect((await later.request<{ pid: number }>("hello")).pid).toBe(host.pid)
    unlinkSync(join(dir, "frozen.fail"))
    expect(await later.request("pty.handoff")).toMatchObject({ sessions: 1 })
  }, 40_000)
})

describe.skipIf(process.platform === "win32")("sessions that start or stop while the host is replaced", () => {
  const evict = async (client: RoveDaemonClient, key: string) => {
    const { sessions } = await client.request<{ sessions: { key: string; generation: string }[] }>("pty.list")
    const expectedGeneration = sessions.find((s) => s.key === key)?.generation
    return client.request("pty.evict", { key, expectedGeneration })
  }

  it("does not start a waiting session on the host that is about to go", async () => {
    const client = await connect()
    for (const key of ["f::first", "f::waiting"]) {
      await open(client, key, LOOP)
      await client.request("pty.detach", { key })
      expect(await evict(client, key)).toEqual({ evicted: true })
    }
    await open(client, "f::first", LOOP)
    writeFileSync(join(dir, "frozen.fail"), "slow")
    const waiting = open(client, "f::waiting", LOOP).catch((err: Error) => err.name)
    await client.request("pty.handoff")
    expect(await waiting).toBe("HANDOFF_IN_PROGRESS")
    const next = await connect()
    const pid = await open(next, "f::waiting", LOOP)
    expect(() => process.kill(pid, 0)).not.toThrow()
  }, 40_000)

  it("does not put a session away while it is being moved", async () => {
    const client = await connect()
    const pid = await open(client, "f::idle", LOOP)
    await client.request("pty.detach", { key: "f::idle" })
    const handoff = client.request("pty.handoff")
    expect(await evict(client, "f::idle")).toEqual({ evicted: false, reason: "handing-off" })
    expect(await handoff).toMatchObject({ sessions: 1 })
    expect(() => process.kill(pid, 0)).not.toThrow()
  }, 40_000)
})
