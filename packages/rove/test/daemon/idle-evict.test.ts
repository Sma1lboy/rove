import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { PtyOpenResult } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import {
  defaultPtyExitsPath,
  defaultPtyHostPidPath,
  defaultPtyHostSocketPath,
} from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { defaultUiPrefsStatePath } from "@sma1lboy/rove-daemon/daemon/infra/product-paths.ts"
import { nodePtyDriver } from "@sma1lboy/rove-daemon/daemon/pty/pty-driver.ts"
import { readPtyExitRecords } from "@sma1lboy/rove-daemon/daemon/pty/pty-exit-store.ts"
import type { PtySessionInfo } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"
import { startPtyHostServer } from "@sma1lboy/rove-daemon/daemon/pty/pty-server.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { daemonRuntime } from "../../src/core/daemon-runtime.ts"
import { type DaemonHarness, bootDaemonHarness, fakeOrchestrator } from "./harness.ts"

const tasks = ["T1", "T2", "T3"].map((id) => ({
  id,
  title: id,
  kind: "task",
  vendor: "claude",
  worktreePath: "/w",
  archived: false,
}))
const orchestrator = fakeOrchestrator({
  listTasks: () => tasks,
  getTask: (id: string) => tasks.find((task) => task.id === id),
  subscribeTasks: (listener: (rows: unknown[]) => void) => {
    listener(tasks)
    return () => {}
  },
})
const ENGINE = `
process.stdin.setRawMode?.(true)
process.stdin.on('data', (d) => process.stdout.write(d))
process.on('SIGTERM', () => {
  process.stdout.write('\\x1b]7501;state=idle\\x07')
  setTimeout(() => process.exit(143), 100)
})
process.stdout.write('ready')`
const COMMAND = [process.execPath, "-e", ENGINE]
const WAIT = { timeout: 15_000, interval: 50 }

let home: string
let host: Awaited<ReturnType<typeof startPtyHostServer>>
let pty: RoveDaemonClient
let daemon: DaemonHarness

async function startHost() {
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
}

const open = (taskId: string) =>
  pty.request<PtyOpenResult>("pty.open", { key: `${taskId}::tab-1`, cwd: home, command: COMMAND })
const says = (taskId: string, state: string) =>
  pty.request("pty.write", { key: `${taskId}::tab-1`, data: `\x1b]7501;state=${state}\x07` })
const sessionOf = async (taskId: string) =>
  (await pty.request<{ sessions: PtySessionInfo[] }>("pty.list")).sessions.find((s) => s.key === `${taskId}::tab-1`)

beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), "rove-idle-evict-"))
  vi.stubEnv("ROVE_HOME_DIR", home)
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] })
  const state = defaultUiPrefsStatePath(home)
  mkdirSync(dirname(state), { recursive: true })
  writeFileSync(state, JSON.stringify({ "engine.idleEvictAbove": 1, "engine.idleEvictAfterMinutes": 90 }))
  await startHost()
  daemon = await bootDaemonHarness({
    home,
    orchestrator,
    server: {
      runtime: {
        ...daemonRuntime,
        foregroundEngines: async (pids) => new Map(pids.map((pid) => [pid, { vendor: "claude" as const, pid }])),
        sessionTranscript: async () => "/saved.jsonl",
        commandsRunning: async () => false,
        screenAsks: async () => false,
      },
    },
  })
})

afterEach(async () => {
  await daemon.close()
  pty.close()
  await host.close()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

it("puts away finished sessions, read or not, keeps the unread mark, files nothing new, and brings it back in place", async () => {
  const client = daemon.client()
  await client.connect()
  let rows: Record<string, { tabs: Record<string, { kind: string; alive: boolean }> }> = {}
  client.on("row.status", (frame) => {
    rows = (frame.payload as { tasks: typeof rows }).tasks
  })
  await client.subscribe({ role: "gui", channels: ["row.status"] })
  const tabStatus = (taskId: string) => rows[taskId]?.tabs["tab-1"]
  const inbox = async (taskId: string) =>
    (await client.request<{ items: { taskId: string; state: string; unread: boolean }[] }>("attention.list")).items
      .filter((item) => item.taskId === taskId)
      .map(({ state, unread }) => ({ state, unread }))

  for (const { id } of tasks) {
    await client.request("tabs.apply", {
      taskId: id,
      ops: [{ op: "open", row: { id: "tab-1", kind: "engine", title: null, spawned: true, sessionId: `s-${id}` } }],
    })
    await open(id)
    await vi.waitFor(async () => expect((await sessionOf(id))?.totalBytes).toBeGreaterThan(0), WAIT)
    await says(id, "working")
    await vi.waitFor(() => expect(tabStatus(id)?.kind).toBe("running"), WAIT)
    vi.setSystemTime(Date.now() + 1_000)
    if (id !== "T2") await says(id, "done")
    await pty.request("pty.detach", { key: `${id}::tab-1` })
  }
  await vi.advanceTimersByTimeAsync(60_000)
  await vi.waitFor(() => expect(tabStatus("T1")).toMatchObject({ kind: "unseen", alive: true }), WAIT)
  expect(await inbox("T1")).toEqual([{ state: "turn_complete", unread: true }])
  await client.request("attention.dismiss", { taskId: "T3", tabId: "tab-1" })
  const before = await sessionOf("T1")

  vi.setSystemTime(Date.now() + 2 * 60 * 60_000)
  await vi.waitFor(async () => {
    await vi.advanceTimersByTimeAsync(60_000)
    expect(await sessionOf("T1")).toMatchObject({ alive: false, evicted: true, restored: true })
    expect(await sessionOf("T3")).toMatchObject({ alive: false, evicted: true })
  }, WAIT)
  await vi.waitFor(() => expect(tabStatus("T1")).toMatchObject({ kind: "unseen", alive: false }), WAIT)
  expect(tabStatus("T3")).toMatchObject({ kind: "idle", alive: false })
  expect(await inbox("T1")).toEqual([{ state: "turn_complete", unread: true }])
  expect(await inbox("T3")).toEqual([])
  expect(readPtyExitRecords(defaultPtyExitsPath(home))).toEqual({})
  expect(await sessionOf("T2")).toMatchObject({ alive: true })

  pty.close()
  await host.close()
  await startHost()
  expect(await sessionOf("T1")).toMatchObject({ alive: false, evicted: true, restored: true })

  const back = await open("T1")
  expect(back).toMatchObject({ alive: true, respawned: true })
  expect(Buffer.from(back.replay, "base64").toString()).toContain("ready")
  const after = await sessionOf("T1")
  expect(after?.evicted).toBeUndefined()
  expect(after?.generation).not.toBe(before?.generation)
}, 40_000)

it("waits for the old engine to end when a put-away session is opened at once", async () => {
  await open("T1")
  await vi.waitFor(async () => expect((await sessionOf("T1"))?.totalBytes).toBeGreaterThan(0), WAIT)
  await pty.request("pty.detach", { key: "T1::tab-1" })
  const live = await sessionOf("T1")
  const evict = (expectedOffset: number) =>
    pty.request("pty.evict", { key: "T1::tab-1", expectedGeneration: live?.generation, expectedOffset })
  expect(await evict(0)).toEqual({ evicted: false, reason: "active" })
  expect(await evict(live?.totalBytes ?? 0)).toEqual({ evicted: true })
  expect(await sessionOf("T1")).toMatchObject({ alive: false, restored: true })
  const back = await open("T1")
  expect(back).toMatchObject({ alive: true, respawned: true })
  expect(back.pid).not.toBe(live?.pid)
}, 20_000)
