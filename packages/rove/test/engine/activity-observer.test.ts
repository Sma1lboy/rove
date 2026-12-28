import { handleOrchestratorEvent } from "@sma1lboy/rove-client/client/remote-orchestrator-events.ts"
import type {
  EngineTabStateMap,
  OrchestratorSignals,
  TaskEngineState,
} from "@sma1lboy/rove-client/client/remote-orchestrator-payloads.ts"
import { engineTitleTurnHint } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { foregroundEngineIn, parsePsSnapshot } from "@sma1lboy/rove-core/engine/session/foreground.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { startActivityObserver } from "@sma1lboy/rove-daemon/daemon/activity/activity-observer.ts"
import { DaemonActivityRegistry } from "@sma1lboy/rove-daemon/daemon/activity/activity-registry.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { tabRowActivity } from "../../src/tui/panes/sidebar/tree-core"

const TASK = "task-1"
const KEY = `${TASK}::tab-1`

interface FakeSession {
  key: string
  alive: boolean
  pid: number | null
  title: string
  totalBytes: number
  restored?: boolean
  command?: string[]
  generation?: string
}

function world(
  opts: {
    silenceMs?: number
    correctAfterMs?: number
    walkEveryTicks?: number
    walk?: (pid: number) => string | null
    sessions?: FakeSession[]
    asks?: () => boolean | null
    scan?: (info: { key: string; sinceOffset: number }) => { offset: number; died: boolean } | null
  } = {},
) {
  const bus = new DaemonEventBus()
  const registry = new DaemonActivityRegistry(bus)
  const engineState = createStateCell<ReadonlyMap<string, TaskEngineState>>(new Map())
  const engineTabState = createStateCell<EngineTabStateMap>(new Map())
  const lifecycle = createStateCell<ReadonlyMap<string, { readonly subagents: number }>>(new Map())
  const signals = {
    engineStateAcc: engineState,
    setEngineStateSig: engineState.set,
    engineTabStateAcc: engineTabState,
    setEngineTabStateSig: engineTabState.set,
    engineLifecycleAcc: lifecycle,
    setEngineLifecycleSig: lifecycle.set,
  } as unknown as OrchestratorSignals
  bus.onPublish((event) => {
    if (event.channel === "engine-state") handleOrchestratorEvent("engine-state", event.payload, signals)
  })

  const state = {
    sessions: (opts.sessions ?? []) as FakeSession[] | null,
    engines: new Map<number, string | null>(),
  }
  const stop = startActivityObserver(
    registry,
    {
      listSessions: () => Promise.resolve(state.sessions),
      foregroundEngines: (pids) => {
        const out = new Map<number, { vendor: string; pid: number } | null>()
        for (const pid of pids) {
          const vendor = opts.walk ? opts.walk(pid) : state.engines.get(pid)
          out.set(pid, vendor ? { vendor, pid: pid + 1 } : null)
        }
        return Promise.resolve(out)
      },
      titleTurnHint: engineTitleTurnHint,
      screenAsks: async () => opts.asks?.() ?? null,
      onScreenAsks: (taskId, tabId, asks) => void registry.reportScreen(taskId, tabId, asks),
      scanEngineExitBanner: opts.scan ? (info) => Promise.resolve(opts.scan?.(info) ?? null) : undefined,
    },
    () => true,
    {
      pollMs: 15,
      silenceMs: opts.silenceMs ?? 60,
      correctAfterMs: opts.correctAfterMs ?? 0,
      absentMs: 0,
      walkEveryTicks: opts.walkEveryTicks ?? 2,
      log: () => {},
    },
  )
  cleanups.push(stop, () => registry.close())

  const row = (tabId: string) => {
    const tabs = engineTabState().get(TASK)
    return tabRowActivity({
      tabId,
      tabActivities: tabs,
    })
  }
  return { bus, registry, state, row, taskRollup: () => engineState().get(TASK) }
}

const cleanups: Array<() => void> = []
beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  for (const fn of cleanups.splice(0)) fn()
  vi.useRealTimers()
})

const waitFor = async (cond: () => boolean, timeoutMs = 1500): Promise<void> => {
  for (let elapsed = 0; !cond(); elapsed += 5) {
    if (elapsed > timeoutMs) throw new Error("condition not met in time")
    await vi.advanceTimersByTimeAsync(5)
  }
}

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)

describe("activity observer", () => {
  it("shows a question on an engine's screen with no terminal view open, until the screen drops it or the engine quits", async () => {
    let asks: boolean | null = null
    const w = world({ asks: () => asks })
    const session = { key: KEY, alive: true, pid: 42, title: "opencode", totalBytes: 100 }
    w.state.sessions = [session]
    w.state.engines.set(42, "opencode")
    await wait(60)
    asks = true
    await waitFor(() => w.row("tab-1")?.state === "permission_needed")
    asks = false
    for (let bytes = 200; w.row("tab-1")?.state === "permission_needed"; bytes += 100) {
      expect(bytes).toBeLessThan(1000)
      w.state.sessions = [{ ...session, totalBytes: bytes }]
      await wait(15)
    }
    asks = true
    w.state.sessions = [{ ...session, totalBytes: 5000 }]
    await waitFor(() => w.row("tab-1")?.state === "permission_needed")
    w.state.engines.set(42, null)
    await waitFor(() => w.row("tab-1")?.state !== "permission_needed")
  })

  it("reads the screen of an engine in a split pane, and claims nothing else for that pane", async () => {
    let asks = false
    const w = world({ asks: () => asks })
    const session = { key: `${KEY}::leaf-2`, alive: true, pid: 42, title: "kimi", totalBytes: 100 }
    w.state.sessions = [session]
    w.state.engines.set(42, "kimi")
    await wait(100)
    expect(w.registry.debugSnapshot().tabs).toEqual({})
    asks = true
    w.state.sessions = [{ ...session, totalBytes: 200 }]
    await waitFor(() => w.registry.stateOf(TASK, "tab-1::leaf-2") === "permission_needed")
    w.state.engines.set(42, null)
    await waitFor(() => w.registry.stateOf(TASK, "tab-1::leaf-2") === "idle")
  })

  it("notices an engine whose process ended on the next pass, not on the next full walk", async () => {
    const w = world({ walkEveryTicks: 100_000, silenceMs: 1_000_000 })
    const pid = 2 ** 30
    w.state.sessions = [{ key: KEY, alive: true, pid, title: "⠂ working", totalBytes: 100 }]
    w.state.engines.set(pid, "claude")
    await waitFor(() => w.row("tab-1")?.state === "running")
    w.state.engines.set(pid, null)

    await waitFor(() => w.row("tab-1")?.state !== "running")
  })

  it("re-seeds a busy session's dot on the first pass after a daemon restart", async () => {
    const w = world()
    w.state.sessions = [{ key: KEY, alive: true, pid: 42, title: "⠂ 修复构建失败", totalBytes: 100 }]
    w.state.engines.set(42, "claude")
    await waitFor(() => w.row("tab-1")?.state === "running")
    expect(w.taskRollup()?.state).toBe("running")
  })

  it("a bot's busy hidden group session never lights the bot's own row", async () => {
    const w = world()
    const group = `${TASK}::grp-0373ce6c-22ae-412c-a101-777ad0a5dda5`
    w.state.sessions = [
      { key: group, alive: true, pid: 43, title: "⠂ researching", totalBytes: 100 },
      { key: KEY, alive: true, pid: 42, title: "⠂ 修复构建失败", totalBytes: 100 },
    ]
    w.state.engines.set(42, "claude")
    w.state.engines.set(43, "claude")
    await waitFor(() => w.row("tab-1")?.state === "running")
    expect(w.row("grp-0373ce6c-22ae-412c-a101-777ad0a5dda5")).toBeUndefined()
  })

  it("flips a hook-claimed running to idle when the engine title rests (ESC, daemon-side)", async () => {
    const w = world()
    w.registry.report(TASK, "turn-start", undefined, "tab-1", { id: "s1" }, "claude")
    expect(w.row("tab-1")?.state).toBe("running")
    w.state.sessions = [{ key: KEY, alive: true, pid: 42, title: "✳ 修复构建失败", totalBytes: 100 }]
    w.state.engines.set(42, "claude")
    await waitFor(() => w.row("tab-1")?.state === "idle")
    expect(w.taskRollup()).toBeUndefined()
  })

  it("a turn whose engine the walk never recognized runs while its title and output say so, and ends when they stop", async () => {
    const w = world({ silenceMs: 90 })
    w.registry.report(TASK, "turn-start", undefined, "tab-1", { id: "s1" }, "claude")
    const session: FakeSession = { key: KEY, alive: true, pid: 42, title: "◑ add the ruler", totalBytes: 100 }
    w.state.sessions = [session]
    for (let i = 0; i < 10; i++) {
      session.totalBytes += 50
      await wait(30)
      expect(w.row("tab-1")?.state).toBe("running")
    }
    await waitFor(() => w.row("tab-1")?.state === "idle")
  })

  it("a frozen working title with silent output downgrades to idle", async () => {
    const w = world({ silenceMs: 60 })
    w.state.sessions = [{ key: KEY, alive: true, pid: 42, title: "⠹ add the ruler", totalBytes: 100 }]
    w.state.engines.set(42, "codex")
    await waitFor(() => w.row("tab-1")?.state === "running")
    await waitFor(() => w.row("tab-1")?.state === "idle")
  })

  it("advancing output keeps an engine WITHOUT title vocabulary running; silence retires it", async () => {
    const w = world({ silenceMs: 90 })
    const session: FakeSession = { key: KEY, alive: true, pid: 42, title: "my-agent", totalBytes: 100 }
    w.state.sessions = [session]
    w.state.engines.set(42, "someCustomEngine")
    await wait(60)
    expect(w.row("tab-1")).toBeUndefined()
    session.totalBytes += 50
    await waitFor(() => w.row("tab-1")?.state === "running")
    await waitFor(() => w.row("tab-1")?.state === "idle")
  })

  it("a dead or vanished session retires its claim — and corrects a stale hook running", async () => {
    const w = world()
    w.registry.report(TASK, "turn-start", undefined, "tab-1", { id: "s1" }, "claude")
    w.state.sessions = [{ key: KEY, alive: false, pid: 42, title: "", totalBytes: 100 }]
    await waitFor(() => w.row("tab-1")?.state === "idle")
  })

  it("an unreachable pty host retires only OBSERVED claims — hook claims stand", async () => {
    const w = world()
    w.state.sessions = [{ key: KEY, alive: true, pid: 42, title: "⠂ working", totalBytes: 100 }]
    w.state.engines.set(42, "claude")
    await waitFor(() => w.row("tab-1")?.state === "running")
    w.registry.report(TASK, "turn-start", undefined, "tab-2", { id: "s2" }, "claude")
    w.state.sessions = null
    await waitFor(() => w.row("tab-1")?.state === "idle")
    expect(w.row("tab-2")?.state).toBe("running")
  })

  it("a pty-host outage never resurrects an already-corrected idle as phantom running", async () => {
    const w = world()
    w.registry.report(TASK, "turn-start", undefined, "tab-1", { id: "s1" }, "claude")
    w.state.sessions = [{ key: KEY, alive: true, pid: 42, title: "✳ 修复构建失败", totalBytes: 100 }]
    w.state.engines.set(42, "claude")
    await waitFor(() => w.row("tab-1")?.state === "idle")

    w.state.sessions = null
    await wait(80)
    expect(w.row("tab-1")?.state).toBe("idle")

    w.state.sessions = [{ key: KEY, alive: true, pid: 42, title: "✳ 修复构建失败", totalBytes: 100 }]
    await wait(80)
    expect(w.row("tab-1")?.state).toBe("idle")
  })

  it("a host blip never re-lights a frozen working title (issue #104)", async () => {
    const w = world({ silenceMs: 60 })
    const frozen = { key: KEY, alive: true, pid: 42, title: "⠹ 从零构建建筑", totalBytes: 100 }
    w.state.sessions = [frozen]
    w.state.engines.set(42, "codex")
    await waitFor(() => w.row("tab-1")?.state === "running")
    await waitFor(() => w.row("tab-1")?.state === "idle")

    w.state.sessions = null
    await wait(60)
    w.state.sessions = [frozen]

    const published: Array<{ channel: string; payload: unknown }> = []
    w.bus.onPublish((event) => published.push(event))
    await wait(180)
    const states = published
      .filter((e) => e.channel === "engine-state")
      .map((e) => (e.payload as { state: string }).state)
    expect(states).not.toContain("running")
    expect(w.row("tab-1")?.state).toBe("idle")
  })

  it("a host blip still lets REAL output re-light the tab", async () => {
    const w = world({ silenceMs: 60 })
    const session = { key: KEY, alive: true, pid: 42, title: "⠹ 从零构建建筑", totalBytes: 100 }
    w.state.sessions = [session]
    w.state.engines.set(42, "codex")
    await waitFor(() => w.row("tab-1")?.state === "idle")
    w.state.sessions = null
    await wait(60)
    w.state.sessions = [session]
    session.totalBytes += 50
    await waitFor(() => w.row("tab-1")?.state === "running")
  })

  it("an engine started by hand in a shell the last walk found empty is seen once its output moves, not a walk cadence later", async () => {
    const w = world({ walkEveryTicks: 10_000 })
    w.state.sessions = [{ key: KEY, alive: true, pid: 42, title: "zsh", totalBytes: 100 }]
    await wait(40)
    w.state.engines.set(42, "codex")
    w.state.sessions = [{ key: KEY, alive: true, pid: 42, title: "⠋ building", totalBytes: 500 }]
    await waitFor(() => w.row("tab-1")?.state === "running")
  })

  it("a fresh hook turn after a correction relights the tab (the retire is not permanent)", async () => {
    const w = world()
    w.registry.report(TASK, "turn-start", undefined, "tab-1", { id: "s1" }, "claude")
    w.state.sessions = [{ key: KEY, alive: true, pid: 42, title: "✳ resting", totalBytes: 100 }]
    w.state.engines.set(42, "claude")
    await waitFor(() => w.row("tab-1")?.state === "idle")
    w.registry.report(TASK, "turn-start", undefined, "tab-1", { id: "s1" }, "claude")
    expect(w.row("tab-1")?.state).toBe("running")
  })

  it("hook events outrank observation: a sticky badge is never overwritten", async () => {
    const w = world()
    w.registry.report(TASK, "awaiting-input", { waiting: "permission" }, "tab-1", { id: "s1" }, "claude")
    w.state.sessions = [{ key: KEY, alive: true, pid: 42, title: "✳ waiting", totalBytes: 100 }]
    w.state.engines.set(42, "claude")
    await wait(100)
    expect(w.row("tab-1")?.state).toBe("permission_needed")
  })

  it("split shell leaves (taskId::tabId::leaf-N keys) claim nothing", async () => {
    const w = world()
    w.state.sessions = [{ key: `${KEY}::leaf-2`, alive: true, pid: 42, title: "⠂ vim", totalBytes: 100 }]
    w.state.engines.set(42, "claude")
    await wait(80)
    expect(w.row("tab-1")).toBeUndefined()
  })

  it("a KNOWN-idle marker replays to a late subscriber, distinguishable from unknown", async () => {
    const w = world({ silenceMs: 40 })
    w.state.sessions = [{ key: KEY, alive: true, pid: 42, title: "✳ resting", totalBytes: 100 }]
    w.state.engines.set(42, "claude")
    await waitFor(() => w.row("tab-1")?.state === "idle")
    const replay = w.registry.replaySnapshot()
    expect(replay.some((p) => p.tabId === "tab-1" && p.state === "idle")).toBe(true)
    expect(replay.some((p) => p.tabId === "tab-9")).toBe(false)
  })

  it("does not claim REST over a working contrib engine (real walk)", async () => {
    const rows = parsePsSnapshot(`
42 1 /bin/zsh -l
43 42 /usr/local/bin/opencode
`)
    const w = world({ silenceMs: 90, walk: (pid) => foregroundEngineIn(rows, pid)?.vendor ?? null })
    const session: FakeSession = { key: KEY, alive: true, pid: 42, title: "opencode", totalBytes: 100 }
    w.state.sessions = [session]
    await wait(40)
    session.totalBytes += 50
    await waitFor(() => w.row("tab-1")?.state === "running")
    await waitFor(() => w.row("tab-1")?.state === "idle")
  })

  it("a tab-scoped idle never clears a rollup another tab owns", async () => {
    const w = world({ silenceMs: 40 })
    w.registry.report(TASK, "turn-start", undefined, "tab-2", { id: "s2" }, "claude")
    w.state.sessions = [{ key: KEY, alive: true, pid: 42, title: "✳ resting", totalBytes: 100 }]
    w.state.engines.set(42, "claude")
    await waitFor(() => w.row("tab-1")?.state === "idle")
    expect(w.taskRollup()?.state).toBe("running")
  })

  describe("a wrapped launch that never shows an engine", () => {
    const WRAPPED = ["/bin/zsh", "-ilc", "claudecpa; printf '⚠ Engine exited (code %s).' $?"]
    type Scan = (info: { key: string; sinceOffset: number }) => { offset: number; died: boolean } | null
    const scanner = (script: Scan[]) => {
      const asked: number[] = []
      const scan: Scan = (info) => {
        asked.push(info.sinceOffset)
        return script[Math.min(asked.length - 1, script.length - 1)]?.(info) ?? null
      }
      return { asked, scan }
    }
    const session = (extra: Partial<FakeSession> = {}): FakeSession => ({
      key: KEY,
      alive: true,
      pid: 42,
      title: "",
      totalBytes: 0,
      command: WRAPPED,
      ...extra,
    })

    it("is scanned for the wrapper banner until it reports the death, then left alone", async () => {
      const { asked, scan } = scanner([
        () => ({ offset: 0, died: false }),
        () => ({ offset: 180, died: false }),
        () => ({ offset: 400, died: true }),
      ])
      const w = world({ scan })
      w.state.sessions = [session()]
      await waitFor(() => asked.length >= 1)
      w.state.sessions = [session({ totalBytes: 180 })]
      await waitFor(() => asked.length >= 2)
      w.state.sessions = [session({ totalBytes: 400 })]
      await waitFor(() => asked.length >= 3)
      w.state.sessions = [session({ totalBytes: 500 })]
      await wait(80)
      expect(asked).toEqual([0, 0, 180])
    })

    it("a quiet launch is not rescanned, and is scanned again whenever it prints", async () => {
      const { asked, scan } = scanner([() => ({ offset: 100, died: false }), () => ({ offset: 260, died: true })])
      const w = world({ scan })
      w.state.sessions = [session({ totalBytes: 100 })]
      await waitFor(() => asked.length >= 1)
      await wait(120)
      expect(asked).toEqual([0])
      w.state.sessions = [session({ totalBytes: 260 })]
      await waitFor(() => asked.length >= 2)
      expect(asked).toEqual([0, 100])
    })

    it("a launch already running at the first list is scanned only for what it prints afterwards", async () => {
      const { asked, scan } = scanner([() => ({ offset: 300, died: true })])
      const w = world({ scan, sessions: [session({ totalBytes: 200 })] })
      await wait(120)
      expect(asked).toEqual([])
      w.state.sessions = [session({ totalBytes: 300 })]
      await waitFor(() => asked.length >= 1)
      expect(asked).toEqual([200])
    })

    it("a shell tab or an unwrapped command is never scanned", async () => {
      const { asked, scan } = scanner([() => ({ offset: 0, died: false })])
      const w = world({ scan })
      w.state.sessions = [session({ command: ["/bin/zsh"] })]
      await wait(120)
      expect(asked).toEqual([])
    })

    it("stops once an engine shows in the session", async () => {
      const { asked, scan } = scanner([() => ({ offset: 0, died: false })])
      const w = world({ scan })
      w.state.engines.set(42, "claude")
      w.state.sessions = [session()]
      await wait(120)
      expect(asked).toEqual([])
    })

    it("a respawned freeze-restored session scans from where its corpse ended", async () => {
      const { asked, scan } = scanner([() => ({ offset: 5000, died: false })])
      const w = world({ scan })
      w.state.sessions = [session({ alive: false, restored: true, totalBytes: 4096 })]
      await wait(40)
      w.state.sessions = [session({ totalBytes: 4200 })]
      await waitFor(() => asked.length > 0)
      expect(asked[0]).toBe(4096)
    })

    it("a launch reopened under the same key (Retry) is scanned again from the start of its fresh ring", async () => {
      const { asked, scan } = scanner([() => ({ offset: 400, died: true }), () => ({ offset: 90, died: false })])
      const w = world({ scan })
      w.state.sessions = [session({ generation: "g1" })]
      await waitFor(() => asked.length === 1)
      await wait(60)
      expect(asked).toEqual([0])
      w.state.sessions = [session({ generation: "g2", totalBytes: 0 })]
      await waitFor(() => asked.length === 2)
      expect(asked).toEqual([0, 0])
    })
  })

  describe("a recorded engine death on a tab whose engine writes no hook event", () => {
    const live = (generation: string): FakeSession => ({
      key: KEY,
      alive: true,
      pid: 42,
      title: "",
      totalBytes: 10,
      generation,
    })
    const die = async (w: ReturnType<typeof world>) => {
      await wait(60)
      w.registry.recordEngineDeath(TASK, "tab-1", { code: 127 }, Date.now())
      expect(w.row("tab-1")?.state).toBe("dead")
    }

    it("is retired when the host reopens the session under a new generation (Retry)", async () => {
      const w = world()
      w.state.sessions = [live("g1")]
      await die(w)
      w.state.sessions = [live("g2")]
      await waitFor(() => w.row("tab-1")?.state !== "dead")
    })

    it("stands when the reopened session's engine died again before the observer saw the reopening (a failed Retry)", async () => {
      const w = world()
      w.state.sessions = [live("g1")]
      await die(w)
      await wait(5)
      w.state.sessions = [live("g2")]
      w.registry.recordEngineDeath(TASK, "tab-1", { code: 1 }, Date.now())
      await wait(150)
      expect(w.row("tab-1")?.state).toBe("dead")
    })

    it("is retired once a walk finds an engine in the session", async () => {
      const w = world()
      w.state.sessions = [live("g1")]
      await die(w)
      w.state.engines.set(42, "claude")
      await waitFor(() => w.row("tab-1")?.state !== "dead")
    })

    it("stands while the session is the same child with no engine", async () => {
      const w = world()
      w.state.sessions = [live("g1")]
      await die(w)
      await wait(150)
      expect(w.row("tab-1")?.state).toBe("dead")
    })
  })
})
