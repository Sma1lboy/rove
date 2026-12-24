import { mkdtemp, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { OpenTurns, type TurnSession } from "@sma1lboy/rove-daemon/daemon/activity/open-turns.ts"
import { attentionInboxItemKey } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import type { PtyChild, PtyExit } from "@sma1lboy/rove-daemon/daemon/pty/pty-driver.ts"
import { readPtyExitRecords, recordEngineExit, recordPtyExit } from "@sma1lboy/rove-daemon/daemon/pty/pty-exit-store.ts"
import { startPtyExitWatch } from "@sma1lboy/rove-daemon/daemon/pty/pty-exit-watch.ts"
import { PtyHost } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { AttentionInboxStore, RESUME_CLAIM_MS } from "@sma1lboy/rove-daemon/daemon/stores/attention-inbox.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const KEY = "task-1::tab-1"
const live: TurnSession = { key: KEY, alive: true, generation: "g1" }

describe("interrupted turns", () => {
  let dir: string
  let clock = 0
  let hostPid: number | null
  let inbox: AttentionInboxStore
  let resumable = true

  const now = () => clock
  const host = (sessions: TurnSession[], pid = hostPid) => ({ pid, sessions })
  const boot = async (drain?: () => Promise<void>) => {
    inbox = new AttentionInboxStore(join(dir, "attention-inbox.json"), new DaemonEventBus(), now)
    await inbox.init()
    const turns = new OpenTurns({
      path: join(dir, "open-turns.json"),
      hostPid: async () => hostPid,
      hostGone: async () => hostPid === null,
      resumable: () => resumable,
      onInterrupted: (...args) => inbox.recordInterrupted(...args),
      now,
      ...(drain ? { drain } : {}),
      confirmMs: 0,
    })
    await turns.init()
    return turns
  }
  const working = async () => {
    const turns = await boot()
    clock = 100
    await turns.report("task-1", "tab-1", "turn-start")
    clock = 200
    await turns.reconcile(host([live]), clock)
    clock = 300
    return turns
  }
  const reasons = () => inbox.snapshot().map((item) => [item.state, item.detail?.interrupted?.reason])

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "rove-open-turns-"))
    hostPid = 10
    resumable = true
    clock = 0
  })
  afterEach(async () => await rm(dir, { recursive: true, force: true, maxRetries: 5 }))

  it("records an engine that died mid-turn, and keeps the record across a Rove restart", async () => {
    const turns = await working()
    await turns.died("task-1", "tab-1", { code: 137, signal: null }, 300)
    expect(reasons()).toEqual([["dead", "engine_exit"]])
    const again = await boot()
    await again.reconcile(host([live]), 400)
    expect(reasons()).toEqual([["dead", "engine_exit"]])
  })

  it("records a turn lost with the whole machine, whether or not a new host is up yet", async () => {
    await working()
    hostPid = null
    await (await boot()).reconcile(null, 400)
    expect(reasons()).toEqual([["restored", "restart"]])
    expect(inbox.snapshot()[0]?.detail?.interrupted).toMatchObject({ startedAt: 100, stoppedAt: 200 })
  })

  it("records a turn whose session came back frozen under a new host", async () => {
    await working()
    hostPid = 11
    await (await boot()).reconcile(host([{ ...live, alive: false, restored: true }]), 400)
    expect(reasons()).toEqual([["restored", "restart"]])
  })

  const quiet: Array<[string, (turns: OpenTurns) => Promise<void>]> = [
    ["the turn finished", (t) => t.report("task-1", "tab-1", "turn-complete")],
    ["the user pressed the interrupt key", (t) => t.reconcile(host([{ ...live, interruptedAt: 250 }]), 300)],
    ["the engine quit cleanly", (t) => t.died("task-1", "tab-1", { code: 0, signal: null }, 300)],
    ["Ctrl+C ended the engine", (t) => t.died("task-1", "tab-1", { code: 130, signal: null }, 300)],
    [
      "the tab was closed",
      async (t) => {
        await t.reconcile(host([]), 300)
        await t.reconcile(host([]), 6_000)
      },
    ],
    ["the engine was replaced on purpose", (t) => t.reconcile(host([{ ...live, generation: "g2" }]), 300)],
    ["the task was deleted", (t) => t.closeTask("task-1")],
  ]
  it.each(quiet)("stays quiet when %s, even if the machine restarts later", async (_why, end) => {
    await end(await working())
    hostPid = null
    await (await boot()).reconcile(null, 400)
    expect(inbox.snapshot()).toEqual([])
  })

  it.each([false, true])(
    "going back, undo and redo stop a running engine without a cut-off notice (its exit seen late: %s)",
    async (seenLate) => {
      const path = join(dir, "pty-exits.json")
      const ends: ((exit: PtyExit) => void)[] = []
      const engines = new PtyHost({
        driver: () => {
          const { promise, resolve } = Promise.withResolvers<PtyExit>()
          ends.push(resolve)
          const kill = (signal: NodeJS.Signals) => resolve({ code: null, signal })
          return { pid: -4000 - ends.length, exited: promise, write() {}, resize() {}, close() {}, kill } as PtyChild
        },
        onSessionExit: (info) => recordPtyExit(info, path),
      })
      const open = () => void engines.open(KEY, { cwd: dir, command: ["claude"], cols: 80, rows: 24 }, {}, () => {})
      const turns = await boot()
      const settled = vi.fn()
      const stop = startPtyExitWatch({ path, turns, inbox, mods: () => ({ handleUiReport: settled }) })
      const look = async () => turns.reconcile(host(engines.list()), clock)
      try {
        open()
        for (const step of [1, 2, 3]) {
          clock = step * 10_000
          await turns.report("task-1", "tab-1", "turn-start")
          clock += 1_000
          await look()
          await engines.kill(KEY)
          expect(readPtyExitRecords(path)[KEY]).toBeUndefined()
          if (seenLate) {
            recordEngineExit({ key: KEY, vendor: "claude", pid: 7, at: new Date().toISOString(), tail: "" }, path)
            await vi.waitFor(() => expect(settled).toHaveBeenCalledTimes(step))
          }
          clock += 1_000
          await look()
          open()
          clock += 1_000
          await look()
          await turns.report("task-1", "tab-1", "turn-interrupted")
          expect([turns.list(), inbox.snapshot()]).toEqual([[], []])
        }
        clock += 1_000
        await turns.report("task-1", "tab-1", "turn-start")
        ends.at(-1)?.({ code: null, signal: "SIGKILL" })
        await vi.waitFor(() => expect(reasons()).toEqual([["dead", "engine_exit"]]))
      } finally {
        stop()
      }
    },
  )

  it("stays quiet when only the daemon restarted, and still catches the next death", async () => {
    await working()
    const turns = await boot()
    await turns.reconcile(host([live]), 400)
    expect(inbox.snapshot()).toEqual([])
    await turns.died("task-1", "tab-1", { code: null, signal: "SIGKILL" }, 500)
    expect(reasons()).toEqual([["dead", "engine_exit"]])
  })

  it("keeps the turn when a host that is handing over answers with an empty list", async () => {
    const turns = await working()
    await turns.reconcile(host([]), 300)
    hostPid = 11
    await turns.reconcile(host([live]), 400)
    expect(turns.list()).toMatchObject([{ generation: "g1", hostPid: 11 }])
    expect(inbox.snapshot()).toEqual([])
  })

  it("stays quiet when the old host answers after its successor has written the pid file", async () => {
    await working()
    const turns = await boot(async () => {
      hostPid = 11
    })
    await turns.reconcile(host([], 10), 300)
    expect(turns.list()).toHaveLength(1)
    await turns.reconcile(host([], 10), 6_000)
    expect(inbox.snapshot()).toEqual([])
  })

  it("keeps a turn that starts during a handoff, and records one its new host never got back", async () => {
    const turns = await boot()
    hostPid = 11
    await turns.report("task-1", "tab-1", "turn-start", 100)
    await turns.reconcile(host([], 10), 300)
    await turns.reconcile(host([live], 11), 400)
    expect(turns.list()).toMatchObject([{ generation: "g1", hostPid: 11 }])
    await turns.reconcile(host([], 12), 500)
    expect(inbox.snapshot()).toEqual([])
    await turns.reconcile(host([], 12), 6_000)
    expect(reasons()).toEqual([["restored", "restart"]])
  })

  it("ignores a late report about an earlier turn", async () => {
    const turns = await working()
    await turns.report("task-1", "tab-1", "turn-start", 40)
    await turns.report("task-1", "tab-1", "turn-complete", 50)
    expect(turns.list()).toMatchObject([{ startedAt: 100 }])
    await turns.report("task-1", "tab-1", "turn-complete", 150)
    expect(turns.list()).toEqual([])
  })

  it("reads the waiting hook events before it judges an engine that exited", async () => {
    const turns: OpenTurns = await boot(async () => await turns.report("task-1", "tab-1", "turn-complete", 250))
    await turns.report("task-1", "tab-1", "turn-start", 100)
    await turns.died("task-1", "tab-1", { code: 137, signal: null }, 300)
    expect(inbox.snapshot()).toEqual([])
  })

  it("does not reopen a finished turn when its start is reported last or its end overtakes it", async () => {
    const turns = await boot()
    await turns.report("task-1", "tab-1", "turn-complete", 150)
    await turns.report("task-1", "tab-1", "turn-start", 100)
    expect(turns.list()).toEqual([])
    const start = turns.report("task-1", "tab-1", "turn-start", 200)
    await turns.report("task-1", "tab-1", "turn-complete", 250)
    await start
    expect(turns.list()).toEqual([])
  })

  it("forgets a cut-off turn when its tab is closed, and keeps the task's other tabs", async () => {
    await boot()
    for (const tab of ["tab-1", "tab-2"])
      await inbox.recordInterrupted("task-1", tab, { reason: "restart", startedAt: 1, stoppedAt: 2 }, 3)
    await inbox.dropClosedTabs("task-1", new Set(["tab-1"]))
    expect(inbox.snapshot().map((item) => item.tabId)).toEqual(["tab-1"])
  })

  it("forgets a prompt whose tab was closed, and keeps a finished reply", async () => {
    await boot()
    await inbox.record("task-1", "awaiting-input", undefined, "tab-1")
    await inbox.record("task-1", "awaiting-input", undefined, "tab-1::leaf-2")
    await inbox.record("task-1", "turn-complete", undefined, "tab-2")
    await inbox.dropClosedTabs("task-1", new Set(["tab-3"]))
    expect(inbox.snapshot().map((item) => item.tabId)).toEqual(["tab-2"])
  })

  it("does not judge while the host cannot be read, and never records an archived session", async () => {
    const turns = await working()
    await turns.reconcile(null, 300)
    expect(turns.list()).toHaveLength(1)
    resumable = false
    await turns.died("task-1", "tab-1", { code: 137, signal: null }, 300)
    expect(inbox.snapshot()).toEqual([])
  })

  it("lets one of two simultaneous continues through, and frees the claim on failure or timeout", async () => {
    const turns = await working()
    await turns.died("task-1", "tab-1", { code: 137, signal: null }, 300)
    const key = attentionInboxItemKey({ taskId: "task-1", tabId: "tab-1" })
    const at = inbox.snapshot()[0]?.at ?? 0
    const claim = () => inbox.update(key, at, "resume")
    expect((await Promise.all([claim(), claim(), claim()])).filter(Boolean)).toHaveLength(1)
    await inbox.update(key, at, "resumeFailed")
    expect(await claim()).not.toBeNull()
    expect(await claim()).toBeNull()
    await inbox.recordEngineDeath("task-1", "tab-1", { exit: { code: 1, signal: null } }, 400)
    await inbox.update(key, at, "resumeFailed")
    const later = inbox.snapshot()[0]?.at ?? 0
    expect(later).not.toBe(at)
    expect(inbox.snapshot()[0]?.detail?.interrupted?.resumingAt).toBeUndefined()
    expect(await inbox.update(key, later, "resume")).not.toBeNull()
    expect(await inbox.update(key, later, "resume")).toBeNull()
    clock += RESUME_CLAIM_MS
    expect(await inbox.update(key, later, "resume")).not.toBeNull()
  })

  it("keeps the cut-off turn on the row when the exit report lands after it", async () => {
    const turns = await working()
    await turns.died("task-1", "tab-1", { code: 137, signal: null }, 300)
    await inbox.recordEngineDeath("task-1", "tab-1", { exit: { code: 137, signal: null } }, 300)
    expect(inbox.snapshot()).toHaveLength(1)
    expect(inbox.snapshot()[0]?.detail).toMatchObject({ exit: { code: 137 }, interrupted: { reason: "engine_exit" } })
    await inbox.record("task-1", "turn-start", undefined, "tab-1")
    expect(inbox.snapshot()).toEqual([])
  })

  it("saves 20 working tabs once a minute, however far apart their turns started", async () => {
    const turns = await boot()
    const file = join(dir, "open-turns.json")
    const sessions = Array.from({ length: 20 }, (_, i) => ({ key: `task-${i}::tab-1`, alive: true, generation: "g1" }))
    for (let i = 0; i < 20; i++) {
      clock = 1_000 + i * 2_000
      await turns.report(`task-${i}`, "tab-1", "turn-start")
      await turns.reconcile(host(sessions.slice(0, i + 1)), clock + 1_000)
    }
    let saves = 0
    let last = (await stat(file)).ino
    for (let at = 42_000; at <= 342_000; at += 2_000) {
      await turns.reconcile(host(sessions), at)
      const { ino } = await stat(file)
      if (ino !== last) saves++
      last = ino
    }
    expect(saves).toBe(5)
    expect(Math.min(...turns.list().map((turn) => turn.seenAt ?? 0))).toBeGreaterThan(342_000 - 60_000)
  })
})
