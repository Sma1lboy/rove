import { type ChildProcess, spawn } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { PtyDataEventPayload, PtyOpenResult } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { handOffSessions } from "../../src/cli/pty-host-cmd.ts"

const HOST = join(import.meta.dirname, "fixtures", "pty-handoff-host.ts")
const LOOP = 'while :; do if read -t 1 l; then eval "$l"; fi; echo tick; done'
const SURE = '(while :; do echo tick; sleep 0.2; done) & while IFS= read -r l; do eval "$l"; done'
const N = Number(process.env.PROBE_ROUNDS ?? 60)
const say = (line: string) => process.stderr.write(`PROBE ${process.platform} ${line}\n`)
const nap = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

let dir: string
let socketPath: string
let pidPath: string
let savedHome: string | undefined
let nth = 0
const hosts: ChildProcess[] = []
const clients: RoveDaemonClient[] = []
const pids: number[] = []

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rove-probe-"))
  socketPath = join(dir, "pty.sock")
  pidPath = join(dir, "pty.pid")
  savedHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = dir
})

afterEach(() => {
  for (const client of clients.splice(0)) client.close()
  try {
    kill(Number(readFileSync(pidPath, "utf8")), "SIGKILL")
  } catch {}
  for (const host of hosts.splice(0)) host.kill("SIGKILL")
  for (const pid of pids.splice(0)) {
    try {
      process.kill(-pid, "SIGKILL")
    } catch {}
    kill(pid, "SIGKILL")
  }
  if (savedHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = savedHome
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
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

async function bootHost(): Promise<void> {
  const host = spawn(process.env.ROVE_TEST_BUN ?? "bun", [HOST, socketPath, pidPath, join(dir, "frozen")], {
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, ROVE_HOME_DIR: dir },
  })
  hosts.push(host)
  let log = ""
  host.stdout?.on("data", (d) => {
    log += d
  })
  host.stderr?.resume()
  for (let i = 0; i < 200 && !log.includes("ready"); i++) await nap(50)
}

async function connect(): Promise<RoveDaemonClient> {
  const client = new RoveDaemonClient(socketPath)
  await client.connect()
  clients.push(client)
  return client
}

async function open(client: RoveDaemonClient, key: string, script: string): Promise<{ key: string; pid: number; at: number }> {
  const { pid } = await client.request<PtyOpenResult>("pty.open", { key, cwd: dir, command: ["bash", "-c", script], cols: 80, rows: 24 })
  pids.push(pid as number)
  return { key, pid: pid as number, at: performance.now() }
}

async function answers(client: RoveDaemonClient, key: string, ms: number): Promise<string | null> {
  const reply = join(dir, `r${nth++}`)
  await client.request("pty.write", { key, data: `echo $$ > ${reply}\n` })
  for (const end = performance.now() + ms; performance.now() < end; await nap(20)) {
    const got = existsSync(reply) && readFileSync(reply, "utf8").trim()
    if (got) return got
  }
  return null
}

const offset = (client: RoveDaemonClient, key: string) =>
  client.request<{ offset: number }>("pty.peek", { key }).then((r) => r.offset)

async function miss(client: RoveDaemonClient, s: { key: string; pid: number; at: number }, wroteAfter: number): Promise<string> {
  const from = await offset(client, s.key)
  await nap(2500)
  const to = await offset(client, s.key)
  const tail = await client.request<{ data: string }>("pty.peek", { key: s.key })
  const again = await answers(client, s.key, 4000)
  const text = JSON.stringify(Buffer.from(tail.data, "base64").toString("utf8").slice(-260))
  return `MISS ${s.key} wrote ${wroteAfter.toFixed(0)}ms after open, alive=${alive(s.pid)} offset ${from}->${to} second=${again === String(s.pid)} tail=${text}`
}

async function handoffs(name: string, script: string, wait: number, gap = 0): Promise<void> {
  await bootHost()
  let client = await connect()
  let asked = 0
  let missed = 0
  for (let round = 0; round < N; round++) {
    const fresh = []
    for (let i = 0; i < 4; i++) fresh.push(await open(client, `p::${round}-${i}`, script))
    if (wait) await nap(wait)
    await client.request("pty.handoff")
    client.close()
    client = await connect()
    if (gap) await nap(gap)
    for (const s of fresh.reverse()) {
      asked++
      const after = performance.now() - s.at
      if ((await answers(client, s.key, 4000)) === String(s.pid)) continue
      missed++
      say(`${name} ${await miss(client, s, after)}`)
    }
    for (const s of fresh) await client.request("pty.kill", { key: s.key, wait: true })
  }
  say(`RESULT ${name}: ${missed} missed of ${asked}`)
  expect(asked).toBe(N * 4)
}

describe.skipIf(process.platform === "win32")("probe: does a session answer after a handoff", () => {
  it("sure child, handed off at once", () => handoffs("sure-at-once", SURE, 0), 600_000)
  it("sure child, handed off after 1.5 s", () => handoffs("sure-after-1500", SURE, 1500), 600_000)
  it("LOOP child, handed off at once", () => handoffs("loop-at-once", LOOP, 0), 600_000)

  it("the original test's timing", async () => {
    await bootHost()
    let client = await connect()
    let asked = 0
    let missed = 0
    let own = []
    for (let i = 0; i < 6; i++) own.push(await open(client, `t6::first-${i}`, LOOP))
    const last: number[] = []
    for (let round = 1; round <= N; round++) {
      client.close()
      await handOffSessions(socketPath)
      client = await connect()
      let after = 0
      for (const s of own) {
        asked++
        after = performance.now() - s.at
        if ((await answers(client, s.key, 4000)) === String(s.pid)) continue
        missed++
        say(`original round ${round} ${await miss(client, s, after)}`)
      }
      last.push(Math.round(after))
      for (const s of own.slice(0, 2)) await client.request("pty.kill", { key: s.key, wait: true })
      own = own.slice(2)
      while (own.length > 9) await client.request("pty.kill", { key: own.shift()?.key, wait: true })
      for (let i = 0; i < 3; i++) own.push(await open(client, `t6::${round}-${i}`, LOOP))
    }
    say(`original: the last opened session was written to after (ms) ${last.join(" ")}`)
    say(`RESULT original: ${missed} missed of ${asked}`)
  }, 600_000)

  it("LOOP child, no handoff at all, written to around its timeout", async () => {
    await bootHost()
    const client = await connect()
    const ticked = new Map<string, number>()
    client.on("pty.data", (frame) => {
      const { key, data } = frame.payload as PtyDataEventPayload & { key: string }
      if (Buffer.from(data, "base64").includes("tick")) ticked.set(key, performance.now())
    })
    const all = []
    for (let i = 0; i < 10; i++) all.push(await open(client, `q::${i}`, LOOP))
    const tally = new Map<string, [number, number]>()
    let recovered = 0
    let lost = 0
    const samples: string[] = []
    await Promise.all(
      all.map(async (s, i) => {
        for (let n = 0; n < N * 2; n++) {
          const seen = ticked.get(s.key)
          while (ticked.get(s.key) === seen) await nap(1)
          const near = n % 2 === 0
          const lead = near ? ((n * 7 + i * 3) % 24) - 12 : 300
          const at = (ticked.get(s.key) as number) + (near ? 1000 + lead : lead)
          while (at - performance.now() > 0) await nap(Math.min(1, at - performance.now()))
          const bin = near ? "within 12 ms of the timeout" : "300 ms after a tick"
          const count = tally.get(bin) ?? [0, 0]
          tally.set(bin, count)
          count[1]++
          if ((await answers(client, s.key, 2500)) === String(s.pid)) continue
          count[0]++
          lost++
          if ((await answers(client, s.key, 2500)) === String(s.pid)) recovered++
          const tail = await client.request<{ data: string }>("pty.peek", { key: s.key })
          if (samples.length < 4) samples.push(JSON.stringify(Buffer.from(tail.data, "base64").toString("utf8").slice(-300)))
        }
      }),
    )
    for (const sample of samples) say(`no-handoff tail ${sample}`)
    for (const [bin, [bad, of]] of tally) say(`RESULT no-handoff, ${bin}: ${bad} missed of ${of}`)
    say(`RESULT no-handoff: ${recovered} of ${lost} missed ones answered the second write`)
  }, 600_000)
})
