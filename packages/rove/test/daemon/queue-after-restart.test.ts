import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { hookSpoolDir, writeHookRecord } from "@sma1lboy/rove-daemon/daemon/activity/hook-spool.ts"
import { defaultPtyHostPidPath, defaultPtyHostSocketPath } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { nodePtyDriver } from "@sma1lboy/rove-daemon/daemon/pty/pty-driver.ts"
import { startPtyHostServer } from "@sma1lboy/rove-daemon/daemon/pty/pty-server.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { daemonRuntime } from "../../src/core/daemon-runtime.ts"
import { type DaemonHarness, bootDaemonHarness, fakeOrchestrator } from "./harness.ts"

const KEY = { taskId: "T1", tabId: "tab-1" }
const task = { id: "T1", title: "t", kind: "task", vendor: "claude", worktreePath: "/w", archived: false }
const orchestrator = fakeOrchestrator({
  listTasks: () => [task],
  getTask: (id: string) => (id === "T1" ? task : undefined),
  subscribeTasks: (listener: (tasks: unknown[]) => void) => {
    listener([task])
    return () => {}
  },
})
const ENGINE = "process.stdin.setRawMode?.(true);process.stdin.on('data',(d)=>process.stdout.write(d))"
const WAIT = { timeout: 8_000, interval: 50 }

let home: string
let host: Awaited<ReturnType<typeof startPtyHostServer>>
let pty: RoveDaemonClient
let daemon: DaemonHarness | undefined
let log: string[]

beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), "rove-queue-restart-"))
  vi.stubEnv("ROVE_HOME_DIR", home)
  log = []
  const socketPath = defaultPtyHostSocketPath(home)
  host = await startPtyHostServer({
    socketPath,
    pidPath: defaultPtyHostPidPath(home),
    freezeDir: join(home, "freeze"),
    driver: await nodePtyDriver(undefined, async () => "test child only"),
    idleExitMs: 60_000,
  })
  pty = new RoveDaemonClient(socketPath)
  await pty.connect()
  await pty.request("pty.open", { key: "T1::tab-1", cwd: home, command: [process.execPath, "-e", ENGINE] })
})

afterEach(async () => {
  await daemon?.close()
  daemon = undefined
  pty.close()
  await host.close()
  vi.unstubAllEnvs()
})

async function boot() {
  daemon = await bootDaemonHarness({
    home,
    orchestrator,
    server: {
      runtime: {
        ...daemonRuntime,
        foregroundEngines: async (pids) => new Map(pids.map((pid) => [pid, { vendor: "claude" as const, pid }])),
        deliverPromptToLiveEngineTabDetailed: async (_target, text) => {
          log.push(text)
          return { outcome: "delivered", tabId: "tab-1" }
        },
      },
    },
  })
  return daemon.client()
}

const says = (state: string) => pty.request("pty.write", { key: "T1::tab-1", data: `\x1b]7501;state=${state}\x07` })

async function tabState(client: RoveDaemonClient) {
  const { activity } = await client.request<{
    activity: { tabs: Record<string, Record<string, { state?: string }>> }
  }>("debug.inspect")
  return activity.tabs.T1?.["tab-1"]?.state
}

const waits = async (client: RoveDaemonClient) =>
  (await client.request<{ items: { waits: string }[] }>("queue.list", {})).items.map((item) => item.waits)

async function queueBehindATurn() {
  await says("working")
  const client = await boot()
  await vi.waitFor(async () => expect(await tabState(client)).toBe("running"), WAIT)
  expect(await client.request("queue.add", { ...KEY, text: "next" })).toMatchObject({ queued: true })
  return client
}

it("sends the next message when Rove restarts just after the turn ended, though the end was already noted", async () => {
  const client = await queueBehindATurn()
  await says("idle")
  await vi.waitFor(async () => expect(await tabState(client)).toBeUndefined(), WAIT)
  await daemon?.close()
  expect(log).toEqual([])

  const after = await boot()
  await vi.waitFor(() => expect(log).toEqual(["next"]), WAIT)
  await vi.waitFor(async () => expect(await waits(after)).toEqual([]), WAIT)
}, 20_000)

it("keeps the message back after a restart while the turn is still running", async () => {
  await queueBehindATurn()
  await daemon?.close()

  const after = await boot()
  await vi.waitFor(async () => expect(await waits(after)).toEqual(["turn"]), WAIT)
  log.push("turn ends")
  await says("idle")
  await vi.waitFor(() => expect(log).toEqual(["turn ends", "next"]), WAIT)
}, 20_000)

it("sends it when an engine that reports only through hooks finished while Rove was down", async () => {
  const client = await boot()
  await client.request("engine.reportEvent", { kind: "turn-start", ...KEY })
  expect(await client.request("queue.add", { ...KEY, text: "next" })).toMatchObject({ queued: true })
  await daemon?.close()
  await writeHookRecord(
    {
      args: ["turn-complete", "--engine", "claude"],
      cwd: "/w",
      env: { ROVE_TASK_ID: "T1", ROVE_TAB_ID: "tab-1" },
      stdin: "{}",
    },
    Date.now(),
    hookSpoolDir(home),
  )
  await boot()
  await vi.waitFor(() => expect(log).toEqual(["next"]), WAIT)
}, 20_000)

it("says the session is stopped when its terminal is gone after a restart", async () => {
  await queueBehindATurn()
  await daemon?.close()
  await pty.request("pty.open", { key: "T1::tab-2", cwd: home, command: [process.execPath, "-e", ENGINE] })
  await pty.request("pty.kill", { key: "T1::tab-1" })
  const after = await boot()
  await vi.waitFor(async () => expect(await waits(after)).toEqual(["engine"]), WAIT)
  expect(log).toEqual([])
}, 20_000)

it("a tab's status changes with every change to what waits for it", async () => {
  const client = await queueBehindATurn()
  const stamp = async () =>
    (await client.request<{ tasks: Record<string, { tabs: Record<string, { queue?: string }> }> }>("status.list")).tasks
      .T1?.tabs["tab-1"]?.queue
  await vi.waitFor(async () => expect(await stamp()).toMatch(/./), WAIT)
  const added = await stamp()
  const { items } = await client.request<{ items: { id: string }[] }>("queue.list", {})
  await client.request("queue.edit", { id: items[0]?.id, text: "text" })
  await vi.waitFor(async () => expect(await stamp()).not.toBe(added), WAIT)
  expect(await stamp()).toMatch(/./)
  await client.request("queue.cancel", { id: items[0]?.id })
  await vi.waitFor(async () => expect(await stamp()).toBe(""), WAIT)
})
