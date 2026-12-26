import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  DaemonActivityRegistry,
  type EngineStatePayload,
} from "@sma1lboy/rove-daemon/daemon/activity/activity-registry.ts"
import { recordEngineExit, recordPtyExit } from "@sma1lboy/rove-daemon/daemon/pty/pty-exit-store.ts"
import { lastErrorLine, startPtyExitWatch } from "@sma1lboy/rove-daemon/daemon/pty/pty-exit-watch.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const dirs: string[] = []
function tmp(): string {
  const dir = mkdtempSync(join(tmpdir(), "rove-pty-exit-watch-"))
  dirs.push(dir)
  return dir
}
beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const settle = (): void => {
  vi.advanceTimersByTime(1_000)
}

function recordOldDeaths(path: string): void {
  for (const n of [1, 2, 3]) recordPtyExit(exitInfo(`task-${n}::tab-1`, `2026-09-0${n}T00:00:00.000Z`), path)
}

function exitInfo(key: string, at: string) {
  return { key, pid: 42, exit: { code: 1, signal: null, at }, tail: "boom\n" }
}

describe("startPtyExitWatch", () => {
  it("fires session.exited for NEW records only, with parsed task/tab", () => {
    const path = join(tmp(), "pty-exits.json")
    recordPtyExit(exitInfo("old-task::tab-1", "2026-01-01T00:00:00.000Z"), path)

    const reports: { kind: string; taskId?: string; detail?: Record<string, unknown> }[] = []
    const stop = startPtyExitWatch({
      path,
      mods: () => ({ handleUiReport: (r) => reports.push(r) }),
    })
    try {
      recordPtyExit({ ...exitInfo("task-9::tab-3", "2026-01-01T12:00:00.000Z"), reason: "rove-update" }, path)
      settle()
      expect(reports).toEqual([])
      recordPtyExit(exitInfo("task-9::tab-3", "2026-01-02T00:00:00.000Z"), path)
      settle()
      expect(reports).toEqual([
        {
          kind: "session.exited",
          taskId: "task-9",
          detail: {
            key: "task-9::tab-3",
            tabId: "tab-3",
            pid: 42,
            code: 1,
            signal: null,
            exitedAt: "2026-01-02T00:00:00.000Z",
            tail: ["boom"],
          },
        },
      ])
      recordPtyExit(exitInfo("task-9::tab-3", "2026-01-02T00:00:00.000Z"), path)
      settle()
      expect(reports.length).toBe(1)
    } finally {
      stop()
    }
  })

  it("an UNREADABLE sweep leaves `seen` intact and resurrects nothing", () => {
    const path = join(tmp(), "pty-exits.json")
    recordOldDeaths(path)

    const reports: { kind: string }[] = []
    const deaths: string[] = []
    const stop = startPtyExitWatch({
      path,
      mods: () => ({ handleUiReport: (r) => reports.push(r) }),
      activity: {
        recordEngineDeath: (taskId, tabId) => void deaths.push(`${taskId}::${tabId}`),
        report: () => true,
      },
    })
    try {
      writeFileSync(path, "", "utf8")
      settle()
      recordOldDeaths(path)
      settle()
      expect(reports).toEqual([])
      expect(deaths).toEqual([])
      recordPtyExit(exitInfo("task-9::tab-3", "2026-09-04T00:00:00.000Z"), path)
      settle()
      expect(deaths).toEqual(["task-9::tab-3"])
    } finally {
      stop()
    }
  })

  it("takes its baseline from the first READABLE sweep when the file was unreadable at start", () => {
    const path = join(tmp(), "pty-exits.json")
    recordPtyExit(exitInfo("old-task::tab-1", "2026-01-01T00:00:00.000Z"), path)
    writeFileSync(path, "{not json", "utf8")

    const reports: { kind: string }[] = []
    const stop = startPtyExitWatch({ path, mods: () => ({ handleUiReport: (r) => reports.push(r) }) })
    try {
      recordPtyExit(exitInfo("old-task::tab-1", "2026-01-01T00:00:00.000Z"), path)
      settle()
      expect(reports).toEqual([])
      recordPtyExit(exitInfo("task-9::tab-3", "2026-01-02T00:00:00.000Z"), path)
      settle()
      expect(reports).toHaveLength(1)
    } finally {
      stop()
    }
  })
})

describe("startPtyExitWatch → activity registry", () => {
  it("publishes a `dead` engine-state carrying the exit code and last error line", () => {
    const path = join(tmp(), "pty-exits.json")
    const bus = new DaemonEventBus()
    const events: { channel: string; payload: unknown }[] = []
    bus.onPublish((event) => events.push(event))
    const published = () =>
      events.filter((e) => e.channel === "engine-state").map((e) => e.payload as EngineStatePayload)
    const activity = new DaemonActivityRegistry(bus)
    const stop = startPtyExitWatch({
      path,
      mods: () => ({ handleUiReport: () => {} }),
      activity,
    })
    try {
      recordPtyExit(
        {
          key: "task-1::tab-1",
          pid: 900,
          exit: { code: 143, signal: null, at: "2026-08-30T12:00:00.000Z" },
          tail: "Error: [provider.auth_error] 403 You've reached your 5-hour usage limit.\nzsh: terminated kimi -y\n",
        },
        path,
      )
      settle()
      const payload = published()
        .filter((p) => p.tabId)
        .at(-1)
      expect(payload?.state).toBe("dead")
      expect(payload?.tabId).toBe("tab-1")
      expect(published().at(-1)).toMatchObject({ taskId: "task-1", state: "dead" })
      expect(payload?.detail?.exit?.code).toBe(143)
      expect(payload?.detail?.exit?.lastLine).toBe("zsh: terminated kimi -y")
    } finally {
      stop()
      activity.close()
    }
  })

  it("does not let an OLD death bury a newer live turn in the same tab", () => {
    const path = join(tmp(), "pty-exits.json")
    const bus = new DaemonEventBus()
    const activity = new DaemonActivityRegistry(bus)
    const stop = startPtyExitWatch({
      path,
      mods: () => ({ handleUiReport: () => {} }),
      activity,
    })
    try {
      activity.report("task-1", "turn-start", undefined, "tab-1")
      recordPtyExit(
        {
          key: "task-1::tab-1",
          pid: 1,
          exit: { code: 1, signal: null, at: "2020-01-01T00:00:00.000Z" },
          tail: "old\n",
        },
        path,
      )
      settle()
      expect(activity.debugSnapshot().tabs["task-1"]?.["tab-1"]?.state).toBe("running")
    } finally {
      stop()
      activity.close()
    }
  })
})

describe("startPtyExitWatch: a quit is not a death", () => {
  it("leaves a code-0 quit and a Ctrl-C idle and out of the Inbox, but still badges a killed engine", () => {
    const path = join(tmp(), "pty-exits.json")
    const activity = new DaemonActivityRegistry(new DaemonEventBus())
    const inboxed: string[] = []
    const quits: string[] = []
    const stop = startPtyExitWatch({
      path,
      mods: () => ({ handleUiReport: () => {} }),
      activity,
      inbox: {
        recordEngineDeath: async (taskId) => void inboxed.push(taskId),
        record: async (taskId, kind) => void quits.push(`${taskId} ${kind}`),
      },
    })
    try {
      activity.report("quit", "turn-complete", undefined, "tab-1")
      activity.report("ctrl-c", "awaiting-input", { waiting: "permission" }, "tab-1")
      recordEngineExit(
        { key: "quit::tab-1", pid: 7, at: "2099-01-01T00:00:00.000Z", tail: "Resume this session with:\n$ \n" },
        path,
      )
      recordEngineExit(
        {
          key: "ctrl-c::tab-1",
          pid: 9,
          at: "2099-01-01T00:00:00.000Z",
          tail: "^C\n  Engine exited (code 130). It was stopped from outside; it did not fail on its own.\n$ \n",
        },
        path,
      )
      recordEngineExit(
        {
          key: "killed::tab-1",
          pid: 8,
          at: "2099-01-01T00:00:00.000Z",
          tail: "  ⚠ Engine exited (code 143). Check Settings → Engines and fix the launch command.\n$ \n",
        },
        path,
      )
      settle()
      const tabs = activity.debugSnapshot().tabs
      expect(tabs.quit?.["tab-1"]?.state).not.toBe("dead")
      expect(tabs["ctrl-c"]?.["tab-1"]?.state ?? "idle").toBe("idle")
      expect(tabs.killed?.["tab-1"]?.state).toBe("dead")
      expect(inboxed).toEqual(["killed"])
      expect(quits).toEqual(["quit turn-interrupted", "ctrl-c turn-interrupted"])
    } finally {
      stop()
      activity.close()
    }
  })
})

describe("startPtyExitWatch with engine-layer records", () => {
  it("fires an engine death exactly once, however many sweeps follow", () => {
    const path = join(tmp(), "pty-exits.json")
    const reports: { detail?: Record<string, unknown> }[] = []
    const stop = startPtyExitWatch({ path, mods: () => ({ handleUiReport: (r) => reports.push(r) }) })
    try {
      recordEngineExit(
        { key: "task-1::tab-1", pid: 7, at: "2026-02-01T00:00:00.000Z", tail: "quota exhausted\n", vendor: "claude" },
        path,
      )
      settle()
      expect(reports).toHaveLength(1)

      recordPtyExit(exitInfo("task-2::tab-9", "2026-02-01T00:01:00.000Z"), path)
      settle()
      expect(reports).toHaveLength(2)
      settle()

      expect(reports.filter((r) => r.detail?.key === "task-1::tab-1")).toHaveLength(1)
    } finally {
      stop()
    }
  })
})

describe("lastErrorLine", () => {
  const DEATH_TAIL = [
    "Error: [provider.auth_error] 403 You've reached your 5-hour usage limit.",
    "zsh: terminated  claude",
    "",
    "  ⚠ Engine exited (code 143). Check Settings → Engines and fix the launch command.",
    "",
    " 󰊠 jacksonc …/macaque  deathwatch   09:15  ",
  ]

  it("prefers the wrapper's banner over the shell prompt printed under it", () => {
    expect(lastErrorLine(DEATH_TAIL)).toContain("Engine exited (code 143)")
  })
})

it("only falls back for a non-signal engine launch failure, even without a mod host", () => {
  const path = join(tmp(), "pty-exits.json")
  writeFileSync(path, JSON.stringify({}))
  const onStartupFailure = vi.fn()
  const stop = startPtyExitWatch({ path, mods: () => null, onStartupFailure })
  try {
    for (const code of [0, 127, 130, 143]) {
      recordEngineExit(
        {
          key: `w${code}::tab-1`,
          pid: 7,
          at: "2099-01-01T00:00:00.000Z",
          tail: `Engine exited (code ${code}). Check Settings`,
        },
        path,
      )
    }
    settle()
    expect(onStartupFailure.mock.calls).toEqual([["w127", "tab-1"]])
  } finally {
    stop()
  }
})
