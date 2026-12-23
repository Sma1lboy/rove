import { type ChildProcess, spawn } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { PtyDataEventPayload, PtyOpenResult } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

const HOST = join(import.meta.dirname, "fixtures", "pty-handoff-host.ts")
const COUNTER = 'i=0; while :; do i=$((i+1)); echo "n$i."; sleep 0.02; done'
const LOOP = 'while :; do if read -t 1 l; then eval "$l"; fi; done'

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
  for (const pid of pids.splice(0)) kill(pid)
  if (existsSync(pidPath)) kill(Number(readFileSync(pidPath, "utf8")))
  host.kill("SIGKILL")
  rmSync(dir, { recursive: true, force: true })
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

      unlinkSync(join(dir, "frozen.fail"))
      const { pid } = await later.request<{ pid: number }>("pty.handoff")
      const next = await connect()
      expect((await next.request<{ pid: number }>("hello")).pid).toBe(pid)
      await ask(next, "moved")
      await answers(next, "moved")
    },
    40_000,
  )
})
