import { type ChildProcess, spawn } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { awaitPasteReady, writeHostedPrompt } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { OpenTurns, type TurnSession } from "@sma1lboy/rove-daemon/daemon/activity/open-turns.ts"
import {
  HANDOFF_FAILED,
  HANDOFF_UNSUPPORTED,
  type PtyDataEventPayload,
  type PtyOpenResult,
} from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { PtyChild, PtyDriver, PtyExit } from "@sma1lboy/rove-daemon/daemon/pty/pty-driver.ts"
import { startPtyHostServer } from "@sma1lboy/rove-daemon/daemon/pty/pty-server.ts"
import { TerminalForwarder } from "rove-bridge/terminal"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { handOffSessions } from "../../src/cli/pty-host-cmd.ts"
import { HostedTaskPty } from "../../src/tui/panes/terminal/pty-hosted.ts"

const HOST = join(import.meta.dirname, "fixtures", "pty-handoff-host.ts")
const LOOP = '(while echo tick; do sleep 1; done) & while IFS= read -r l; do eval "$l"; done'

let dir: string
let socketPath: string
let pidPath: string
let savedHome: string | undefined
let dumpLog = () => ""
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
  try {
    kill(Number(readFileSync(pidPath, "utf8")), "SIGKILL")
  } catch {}
  for (const host of hosts.splice(0)) host.kill("SIGKILL")
  for (const pid of pids.splice(0)) kill(pid, "SIGKILL")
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
  dumpLog = () => log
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

  it("does not report a working turn as interrupted while or after the host is replaced", async () => {
    await bootHost()
    const { client } = await connect()
    await openLoop(client, "t5::tab-1")
    const hostPid = async () => Number(readFileSync(pidPath, "utf8")) || null
    const cut: string[] = []
    const turns = new OpenTurns({
      path: join(dir, "open-turns.json"),
      hostPid,
      hostGone: async () => !alive((await hostPid()) ?? 0),
      resumable: () => true,
      onInterrupted: async (_task, _tab, { reason }) => void cut.push(reason),
      confirmMs: 0,
    })
    const poll = async (): Promise<number | null> => {
      const askedAt = Date.now()
      const probe = new RoveDaemonClient(socketPath)
      const listed = await probe
        .connect()
        .then(() => probe.request<{ pid: number; sessions: TurnSession[] }>("pty.list"))
        .catch(() => null)
        .finally(() => probe.close())
      await turns.reconcile(listed, askedAt)
      return listed?.pid ?? null
    }
    await turns.report("t5", "tab-1", "turn-start", Date.now() - 1)
    await poll()

    let done = false
    const handoff = client.request<{ pid: number }>("pty.handoff").finally(() => {
      done = true
    })
    while (!done) await poll()
    const { pid } = await handoff
    await until(async () => (await poll()) === pid, "the new host to answer")
    expect(cut).toEqual([])
    expect(turns.list()).toMatchObject([{ taskId: "t5", hostPid: pid }])

    kill(pid, "SIGKILL")
    await until(async () => (await poll()) === null && turns.list().length === 0, "the lost host to be noticed")
    expect(cut).toEqual(["restart"])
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

  it.each(Array.from({ length: 25 }, (_, i) => i))("round trip %i keeps every session its own across repeated handoffs, with sessions closed and opened in between", async () => {
    await bootHost()
    const own = new Map<string, number>()
    const add = async (client: RoveDaemonClient, key: string) => {
      own.set(key, (await openLoop(client, key)).pid as number)
    }
    const first = await connect()
    for (let i = 0; i < 6; i++) await add(first.client, `t6::first-${i}`)
    for (let round = 1; round <= 5; round++) {
      const handed = await handOffSessions(socketPath)
      if (handed.lost.length > 0)
        console.log(`DIAG lost ${handed.lost} own ${JSON.stringify([...own])} alive ${handed.lost.map((k) => alive(own.get(k) as number))}\n${dumpLog()}`)
      expect(handed).toMatchObject({ kept: own.size, lost: [] })
      const { client } = await connect()
      for (const [key, pid] of own) {
        const reply = join(dir, `${round}-${key.replaceAll(":", "_")}`)
        await client.request("pty.write", { key, data: `echo $$ > ${reply}\n` })
        await until(() => existsSync(reply) && readFileSync(reply, "utf8").trim(), `round ${round}: ${key} to answer`)
        expect(Number(readFileSync(reply, "utf8"))).toBe(pid)
      }
      for (const key of [...own.keys()].slice(0, 2)) {
        await client.request("pty.kill", { key, wait: true })
        own.delete(key)
      }
      for (let i = 0; i < 3; i++) await add(client, `t6::${round}-${i}`)
    }
  }, 90_000)

  it("keeps a moved session whose program lets go of its terminal for a moment", async () => {
    await bootHost()
    const { client } = await connect()
    const reply = join(dir, "back")
    const script = `while [ ! -e ${dir}/go ]; do sleep 0.1; done; exec <&- >&- 2>&-; sleep 1; exec <>/dev/tty >&0 2>&0; echo back-again; read -r l; echo "$l" > ${reply}; sleep 60`
    const { pid } = await client.request<PtyOpenResult>("pty.open", {
      key: "t8::tab-1",
      cwd: dir,
      command: ["sh", "-c", script],
    })
    pids.push(pid as number)
    await handOffSessions(socketPath)
    const next = await connect()
    writeFileSync(join(dir, "go"), "")
    await new Promise((resolve) => setTimeout(resolve, 2500))
    expect(alive(pid as number)).toBe(true)
    await next.client.request("pty.write", { key: "t8::tab-1", data: "typed\n" })
    await until(() => existsSync(reply) && readFileSync(reply, "utf8").includes("typed"), "the program to read again")
  }, 30_000)

  it("moves nothing when the running host would hand one terminal to two sessions", async () => {
    const oldHost = await bootHost({ ROVE_TEST_REPEAT_TERMINAL: "1" })
    const { client } = await connect()
    const opened = [await openLoop(client, "t7::tab-1"), await openLoop(client, "t7::tab-2")]
    await expect(handOffSessions(socketPath)).rejects.toThrow("no session was moved")
    expect((await client.request<{ pid: number }>("hello")).pid).toBe(oldHost.pid)
    for (const [i, { pid }] of opened.entries()) {
      const reply = join(dir, `kept-${i}`)
      await client.request("pty.write", { key: `t7::tab-${i + 1}`, data: `echo $$ > ${reply}\n` })
      await until(() => existsSync(reply) && readFileSync(reply, "utf8").trim(), "a session to answer")
      expect(Number(readFileSync(reply, "utf8"))).toBe(pid)
    }
  }, 30_000)

  it("names the sessions that did not survive the handoff", async () => {
    const oldHost = await bootHost()
    const { client } = await connect()
    await openLoop(client, "t8::tab-1")
    const victim = (await openLoop(client, "t8::tab-2")).pid as number
    const handed = handOffSessions(socketPath)
    await exitOf(oldHost)
    kill(victim, "SIGKILL")
    expect(await handed).toMatchObject({ kept: 1, lost: ["t8::tab-2"] })
  }, 30_000)

  it("a multi-line message to a long-running session still arrives as one paste after the host is replaced", async () => {
    await bootHost()
    const first = await connect()
    const key = "t4::tab-1"
    const sink = join(dir, "received.txt")
    const flood = "yes 'a long-running session keeps printing' | head -c 700000"
    const opened = await first.client.request<PtyOpenResult>("pty.open", {
      key,
      cwd: dir,
      command: ["bash", "-c", `stty raw -echo; printf '\\033[?2004h'; ${flood}; cat > ${sink}`],
      cols: 80,
      rows: 24,
    })
    if (opened.pid) pids.push(opened.pid)
    await until(async () => {
      const peek = await first.client.request<{ offset: number; data: string }>("pty.peek", { key })
      return peek.offset >= 700_000 && !Buffer.from(peek.data, "base64").includes("\x1b[?2004h")
    }, "the paste-mode announcement to scroll out of the buffer")

    await first.client.request("pty.handoff")
    const second = await connect()
    const prompt = "[ROVE PEER] from task A (reply: `rove api send --task-id A`)\n\nsucceeded: merged\nline two"
    const ready = await awaitPasteReady(second.client, key, { timeoutMs: 500 })
    await writeHostedPrompt(second.client, key, prompt, { ready })

    const wrapped = `\x1b[200~${prompt}\x1b[201~\r`
    await until(() => existsSync(sink) && readFileSync(sink, "utf8").length >= wrapped.length, "the message to land")
    expect(readFileSync(sink, "utf8")).toBe(wrapped)
  }, 30_000)
})

const COUNTER = 'i=0; while :; do i=$((i+1)); echo "n$i."; sleep 0.1; done'

function counts(text: string): number[] {
  return [...text.matchAll(/n(\d+)\./g)].map((m) => Number(m[1]))
}

const consecutive = (seen: number[]): number[] => seen.map((_, i) => i + 1)

describe.skipIf(process.platform === "win32")("pty host clients across a live handoff", () => {
  beforeEach(() => {
    process.env.ROVE_PTY_SOCKET_PATH = socketPath
    process.env.ROVE_PTY_PID_PATH = pidPath
  })
  afterEach(() => {
    Reflect.deleteProperty(process.env, "ROVE_PTY_SOCKET_PATH")
    Reflect.deleteProperty(process.env, "ROVE_PTY_PID_PATH")
  })

  it("keeps a TUI handle and a web stream live, replaying only the gap, then reports a lost host", async () => {
    await bootHost()
    const tui = new HostedTaskPty({
      taskId: "t5::tab-1",
      cwd: dir,
      command: ["bash", "-c", COUNTER],
      cols: 60,
      rows: 12,
      scrollback: 1000,
    })
    const screen = () =>
      tui
        .capture()
        .map((row) => row.map((c) => c.text).join(""))
        .join("\n")
    await until(() => counts(screen()).length > 2, "TUI output")
    pids.push(tui.shellPid as number)

    let web = ""
    const events: string[] = []
    const forwarder = new TerminalForwarder(new RoveDaemonClient(socketPath), (frame) => {
      const { event, data } = JSON.parse(frame) as { event: string; data: { data?: string; replay?: string } }
      events.push(event)
      web += Buffer.from(data.data ?? data.replay ?? "", "base64").toString("utf8")
    })
    const attached = await forwarder.attach("t5", "tab-1", dir)
    web = Buffer.from(attached.replay, "base64").toString("utf8") + web

    const { client } = await connect()
    const { pid: successor } = await client.request<{ pid: number }>("pty.handoff")
    const mark = Math.max(...counts(screen()))
    await until(() => Math.max(...counts(screen())) > mark + 5, "TUI output from the successor")
    await until(() => Math.max(...counts(web)) > mark + 5, "web output from the successor")

    expect(tui.killed).toBe(false)
    expect(counts(screen())).toEqual(consecutive(counts(screen())))
    expect(counts(web)).toEqual(consecutive(counts(web)))
    expect(events).not.toContain("term.exit")
    expect(events).not.toContain("term.reset")
    tui.write("typed-after\n")
    await until(() => screen().includes("typed-after"), "TUI input on the successor")

    kill(successor, "SIGKILL")
    await until(() => tui.killed && events.includes("term.exit"), "both clients give up")
    expect(await new RoveDaemonClient(socketPath).connect().catch((e: Error) => e)).toBeInstanceOf(Error)
    forwarder.dispose()
  }, 30_000)
})

class FakeChild {
  static nextPid = -3000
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

  it.skipIf(process.platform === "win32")("goes ahead when a session ends just as the handoff starts", async () => {
    class EndingChild extends FakeChild {
      override readonly pid = 2 ** 30
      get handoff() {
        setImmediate(() => this.kill("SIGHUP"))
        return { fds: [], release: () => {} }
      }
    }
    const server = await startPtyHostServer({
      socketPath,
      pidPath,
      freezeDir: join(dir, "frozen"),
      driver: () => new EndingChild() as unknown as PtyChild,
      handoffCommand: () => ["false"],
    })
    try {
      const { client } = await connect()
      await client.request("pty.open", { key: "t5::tab-1", cwd: dir, command: ["x"] })
      const err = await client.request("pty.handoff").catch((e: Error) => e)
      expect((err as Error).name).toBe(HANDOFF_FAILED)
      client.close()
    } finally {
      await server.close()
    }
  })
})
