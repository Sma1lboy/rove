import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { keepAlive } from "@sma1lboy/rove-core/engine/session/session-launch.ts"
import { startActivityObserver } from "@sma1lboy/rove-daemon/daemon/activity/activity-observer.ts"
import {
  engineExitCodeFromTail,
  readPtyExitRecords,
  recordEngineExit,
  recordPtyExit,
  wrapperBannerCodeFromTail,
} from "@sma1lboy/rove-daemon/daemon/pty/pty-exit-store.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

let dir: string
let path: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rove-engine-exit-"))
  path = join(dir, "pty-exits.json")
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const INCIDENT_TAIL =
  "Error: [provider.auth_error] 403 You_ve reached your 5-hour usage limit.\r\n" +
  "zsh: terminated  kimi -y\r\n" +
  "\x1b[33m  Engine exited (code 143). Check Settings\x1b[0m\r\n"

describe("engine exit code scrape", () => {
  it("reads the wrapper banner's code and null when absent", () => {
    expect(engineExitCodeFromTail(["  Engine exited (code 143). Check Settings"])).toBe(143)
    expect(engineExitCodeFromTail(["all quiet", "$ "])).toBeNull()
  })

  it("the live scan takes only the wrapper's own row, not a shell echo of the text", () => {
    expect(wrapperBannerCodeFromTail(["", "  ⚠ Engine exited (code 137). Check Settings → Engines and"])).toBe(137)
    expect(wrapperBannerCodeFromTail(["% printf '⚠ Engine exited (code 1). Check Settings'"])).toBeNull()
    expect(wrapperBannerCodeFromTail(["Engine exited (code 1)", "% "])).toBeNull()
  })
})

describe("the launch wrapper's last line", () => {
  const ran = (code: number) => {
    const sh = spawnSync("/bin/sh", ["-c", keepAlive(`(exit ${code})`)], {
      encoding: "utf8",
      env: { ...process.env, SHELL: "/usr/bin/true" },
    })
    return sh.stdout.split("\n")
  }

  it.each([129, 130, 137, 143])("a stop by a signal (%i) says so, and is still read back", (code) => {
    const tail = ran(code)
    expect(tail.join("\n")).toContain("It was stopped from outside; it did not fail on its own.")
    expect(tail.join("\n")).not.toContain("Check Settings")
    expect(wrapperBannerCodeFromTail(tail)).toBe(code)
    expect(engineExitCodeFromTail(tail)).toBe(code)
  })

  it("a failure points at what the engine printed, not at the launch command, and is still read back", () => {
    expect(ran(1).join("\n")).toContain("(code 1). The lines above say why; this tab is now a shell.")
    expect(wrapperBannerCodeFromTail(ran(1))).toBe(1)
    expect(ran(0).join("\n")).toContain("Engine ended.")
  })
})

describe("engine death records", () => {
  it("persists the incident shape: code, vendor, tail, live parent", () => {
    recordEngineExit(
      { key: "t1::tab-1", vendor: "kimi", pid: 5150, at: "2026-08-30T12:00:00.000Z", tail: INCIDENT_TAIL },
      path,
    )
    const record = readPtyExitRecords(path)["t1::tab-1#engine"]
    expect(record).toMatchObject({
      key: "t1::tab-1",
      layer: "engine",
      vendor: "kimi",
      pid: 5150,
      code: 143,
      signal: null,
      parentAlive: true,
    })
    expect(record?.tail.join("\n")).toContain("5-hour usage limit")
    expect(record?.tail.join("\n")).not.toContain("\x1b")
  })

  it("keeps both layers of one tab — an engine death is not a PTY death", () => {
    recordEngineExit({ key: "t1::tab-1", vendor: "kimi", pid: 1, at: "2026-08-30T12:00:00.000Z", tail: "" }, path)
    recordPtyExit(
      { key: "t1::tab-1", pid: 2, exit: { code: 1, signal: null, at: "2026-08-30T13:00:00.000Z" }, tail: "" },
      path,
    )
    const records = readPtyExitRecords(path)
    expect(records["t1::tab-1#engine"]?.layer).toBe("engine")
    expect(records["t1::tab-1"]?.layer).toBe("pty")
  })
})

interface WalkFires {
  readonly exits: Array<Record<string, unknown>>
  readonly absent: Array<Record<string, unknown>>
}

function observeWalk(steps: readonly (string | null)[]): Promise<WalkFires> {
  const fired: Array<Record<string, unknown>> = []
  const absent: Array<Record<string, unknown>> = []
  let walk = 0
  const stop = startActivityObserver(
    { observeTab: () => "noop", close: () => {} } as never,
    {
      listSessions: () => Promise.resolve([{ key: "t1::tab-1", alive: true, pid: 777, title: "", totalBytes: 1 }]),
      foregroundEngines: (pids) => {
        const vendor = steps[Math.min(walk, steps.length - 1)] ?? null
        walk++
        return Promise.resolve(new Map(pids.map((pid) => [pid, vendor ? { vendor, pid: 9001 } : null])))
      },
      titleTurnHint: () => null,
      onEngineExit: (info) => {
        fired.push({ ...info })
      },
      onEngineAbsentAtStart: (info) => {
        absent.push({ ...info })
      },
    },
    () => true,
    { pollMs: 5, walkEveryTicks: 1, log: () => {} },
  )
  return new Promise((resolve) => {
    setTimeout(
      () => {
        stop()
        resolve({ exits: fired, absent })
      },
      5 * steps.length + 80,
    )
  })
}

describe("observer engine-death edge", () => {
  it("fires once on vendor → no-engine, and not again while it stays gone", async () => {
    const { exits } = await observeWalk(["kimi", "kimi", null, null, null])
    expect(exits).toEqual([{ taskId: "t1", tabId: "tab-1", key: "t1::tab-1", vendor: "kimi", pid: 9001 }])
  })

  it("fires again when an engine is restarted and dies a second time", async () => {
    expect((await observeWalk(["kimi", null, "kimi", null, null])).exits).toHaveLength(2)
  })
})

describe("observer boot reconciliation", () => {
  it("reports a live, engine-free session on the first walk", async () => {
    const { absent, exits } = await observeWalk([null, null, null])
    expect(absent).toEqual([{ taskId: "t1", tabId: "tab-1", key: "t1::tab-1" }])
    expect(exits).toEqual([])
  })

  it("stays silent when the first walk finds an engine — including after it later dies", async () => {
    const { absent, exits } = await observeWalk(["kimi", "kimi", null, null])
    expect(absent).toEqual([])
    expect(exits).toHaveLength(1)
  })
})
