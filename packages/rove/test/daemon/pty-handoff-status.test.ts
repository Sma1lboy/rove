import { type ChildProcess, spawn } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { engineTitleTurnHint } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { listObservedPtyHost } from "@sma1lboy/rove-daemon/daemon/activity/activity-observer-io.ts"
import { startActivityObserver } from "@sma1lboy/rove-daemon/daemon/activity/activity-observer.ts"
import { DaemonActivityRegistry } from "@sma1lboy/rove-daemon/daemon/activity/activity-registry.ts"
import { programStatusActivity } from "@sma1lboy/rove-daemon/daemon/activity/program-status-activity.ts"
import { watchProgramStatus } from "@sma1lboy/rove-daemon/daemon/activity/program-status-watch.ts"
import type { DaemonRequestName } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { AttentionInboxStore } from "@sma1lboy/rove-daemon/daemon/stores/attention-inbox.ts"
import { PromptQueue } from "@sma1lboy/rove-daemon/daemon/stores/prompt-queue.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

const HOST = join(import.meta.dirname, "fixtures", "pty-handoff-host.ts")
const KEY = "task::tab-1"
const SHELL = String.raw`stty raw -echo; printf '\033]7501;?\033\\'; IFS= read -r -d '\' _; stty sane; echo listening
while :; do if read -r -t 1 l; then eval "$l"; fi; done`
const SILENCE_MS = 2500

let dir: string
let socketPath: string
let pidPath: string
const saved: Record<string, string | undefined> = {}
const undo: Array<() => unknown> = []

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rove-handstat-"))
  socketPath = join(dir, "pty.sock")
  pidPath = join(dir, "pty.pid")
  for (const [name, value] of [
    ["ROVE_HOME_DIR", dir],
    ["ROVE_PTY_SOCKET_PATH", socketPath],
  ] as const) {
    saved[name] = process.env[name]
    process.env[name] = value
  }
})

afterEach(async () => {
  for (const step of undo.splice(0).reverse()) await step()
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) Reflect.deleteProperty(process.env, name)
    else process.env[name] = value
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
})

function kill(pid: number): void {
  try {
    process.kill(pid, "SIGKILL")
  } catch {}
}

async function until(probe: () => unknown, what: string, ms = 15_000): Promise<void> {
  const deadline = Date.now() + ms
  while (!(await probe())) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

async function world(oldRecords: boolean) {
  const host: ChildProcess = spawn(process.env.ROVE_TEST_BUN ?? "bun", [HOST, socketPath, pidPath, join(dir, "f")], {
    stdio: ["ignore", "pipe", "inherit"],
    env: { ...process.env, ...(oldRecords ? { ROVE_TEST_OLD_RECORDS: "1" } : {}) },
  })
  undo.push(() => kill(Number(readFileSync(pidPath, "utf8"))))
  let log = ""
  host.stdout?.on("data", (chunk) => {
    log += chunk
  })
  await until(() => log.includes("ready"), "the host to start")

  const ask = async <T>(verb: DaemonRequestName, payload?: object): Promise<T> => {
    const client = new RoveDaemonClient(socketPath)
    await client.connect()
    try {
      return await client.request<T>(verb, payload)
    } finally {
      client.close()
    }
  }
  const { pid } = await ask<{ pid: number }>("pty.open", { key: KEY, cwd: dir, command: ["bash", "-c", SHELL] })
  undo.push(() => kill(pid))
  await until(async () => {
    const { data } = await ask<{ data: string }>("pty.peek", { key: KEY })
    return Buffer.from(data, "base64").includes("listening")
  }, "the session to take commands")

  const bus = new DaemonEventBus()
  const activity = new DaemonActivityRegistry(bus)
  const inbox = new AttentionInboxStore(join(dir, "inbox.json"), bus)
  await inbox.init()
  const sent: string[] = []
  const stateOf = () => activity.stateOf("task", "tab-1")
  const queue = new PromptQueue(
    bus,
    stateOf,
    async (item) => {
      sent.push(`${item.text} at ${stateOf()}`)
      return null
    },
    Date.now,
    async () => {},
  )
  const receive = programStatusActivity(activity, () => true, inbox)
  const looks = new Map<number, number>()
  const stopWatch = watchProgramStatus(receive, { socketPath, retryMs: 50 })
  const stopObserver = startActivityObserver(
    activity,
    {
      listSessions: async () => {
        const listed = await listObservedPtyHost(undefined)
        if (listed?.pid) looks.set(listed.pid, (looks.get(listed.pid) ?? 0) + 1)
        return listed?.sessions ?? null
      },
      foregroundEngines: async (pids) => new Map(pids.map((p) => [p, { vendor: "claude", pid: p }])),
      titleTurnHint: engineTitleTurnHint,
      onProgramStatusEvent: receive,
    },
    () => true,
    { pollMs: 50, silenceMs: SILENCE_MS, correctAfterMs: 0, log: () => {} },
  )
  undo.push(async () => {
    await stopObserver()
    await stopWatch()
    await queue.close()
    activity.close()
  })

  const type = (line: string) => ask("pty.write", { key: KEY, data: `${line}\n` })
  return {
    sent,
    queue,
    inbox,
    stateOf,
    type,
    says: async (status: string) => {
      await type(`printf '\\033]7501;state=${status}:app=claude-code\\007\\033]0;a bare title\\007'`)
      await until(async () => {
        const session = (await listObservedPtyHost(undefined))?.sessions[0]
        return session?.title === "a bare title" && status.startsWith(session.programStatusEvent?.status?.state ?? "?")
      }, `the host to hear ${status}`)
    },
    handOff: async () => {
      const next = await ask<{ pid: number }>("pty.handoff")
      await until(() => (looks.get(next.pid) ?? 0) > 5, "the daemon to look at the new host")
      return next.pid
    },
  }
}

describe.skipIf(process.platform === "win32")("what the daemon knows of a session after its host is replaced", () => {
  for (const [from, oldRecords] of [
    ["this version", false],
    ["a version that sends no status", true],
  ] as const) {
    it(`a turn still running under a host from ${from} keeps its queued message until the turn ends`, async () => {
      const w = await world(oldRecords)
      await w.says("working")
      await until(() => w.stateOf() === "running", "the turn to start")
      expect(w.queue.add({ taskId: "task", tabId: "tab-1", text: "next" }).queued).toBe(true)
      await w.handOff()
      expect(w.stateOf()).toBe("running")
      expect(w.sent).toEqual([])
      await w.says("done")
      await until(() => w.sent.length > 0, "the queued message")
      expect(w.sent).toEqual(["next at turn_complete"])
    }, 40_000)

    it(`a prompt waiting for approval under a host from ${from} gets no queued message, and is not announced again`, async () => {
      const w = await world(oldRecords)
      await w.says("working")
      await until(() => w.stateOf() === "running", "the turn to start")
      w.queue.add({ taskId: "task", tabId: "tab-1", text: "next" })
      await w.says("blocked:kind=permission")
      await until(() => w.stateOf() === "permission_needed", "the approval")
      await until(() => w.inbox.snapshot().length === 1, "the Inbox item")
      const announced = w.inbox.snapshot()
      await w.handOff()
      await new Promise((resolve) => setTimeout(resolve, SILENCE_MS + 500))
      expect(w.stateOf()).toBe("permission_needed")
      expect(w.sent).toEqual([])
      expect(w.inbox.snapshot()).toEqual(announced)
      await w.says("working")
      await until(() => w.stateOf() === "running", "the answer to be seen")
      expect(w.sent).toEqual([])
      await w.says("done")
      await until(() => w.sent.length > 0, "the queued message")
      expect(w.sent).toEqual(["next at turn_complete"])
    }, 40_000)

    it(`a finished session under a host from ${from} stays finished, and its next turn is seen`, async () => {
      const w = await world(oldRecords)
      await w.says("working")
      await w.says("done")
      await until(() => w.stateOf() === "turn_complete" && w.inbox.snapshot().length === 1, "the turn to end")
      const announced = w.inbox.snapshot()
      await w.handOff()
      expect(w.stateOf()).toBe("turn_complete")
      expect(w.inbox.snapshot()).toEqual(announced)
      await w.says("working")
      await until(() => w.stateOf() === "running", "the next turn")
      expect(w.queue.add({ taskId: "task", tabId: "tab-1", text: "next" }).queued).toBe(true)
      expect(w.sent).toEqual([])
    }, 40_000)
  }

  it("a session whose status is lost counts as working while it prints, and gets its message once it is quiet", async () => {
    const w = await world(true)
    await w.says("working")
    await until(() => w.stateOf() === "running", "the turn to start")
    w.queue.add({ taskId: "task", tabId: "tab-1", text: "next" })
    const stop = join(dir, "stop")
    await w.type(
      `yes 'a long turn prints a lot' | head -c 3000000; while [ ! -e ${stop} ]; do echo tick; sleep 0.2; done`,
    )
    await until(async () => {
      const listed = await listObservedPtyHost(undefined)
      return (listed?.sessions[0]?.totalBytes ?? 0) > 3_000_000
    }, "the status to scroll out of the buffer")
    await w.handOff()
    const kept = await listObservedPtyHost(undefined)
    expect(kept?.sessions[0]?.programStatusEvent).toBeUndefined()
    await new Promise((resolve) => setTimeout(resolve, SILENCE_MS + 500))
    expect(w.stateOf()).toBe("running")
    expect(w.sent).toEqual([])
    writeFileSync(stop, "")
    await until(() => w.sent.length > 0, "the queued message")
    expect(w.sent).toEqual(["next at idle"])
  }, 40_000)
})
