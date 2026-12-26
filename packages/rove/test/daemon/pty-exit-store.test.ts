import { spawn } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import {
  compareByExitAtDesc,
  forgetPtyExit,
  plainTail,
  readPtyExitRecords,
  recordEngineExit,
  recordPtyExit,
} from "@sma1lboy/rove-daemon/daemon/pty/pty-exit-store.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

let dir: string
let path: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rove-pty-exits-"))
  path = join(dir, "pty-exits.json")
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

const endInfo = (over: Partial<Parameters<typeof recordPtyExit>[0]> = {}) => ({
  key: "t1::tab-1",
  pid: 4242,
  exit: { code: 1, signal: null, at: "2026-08-11T00:00:00.000Z" },
  tail: "[31mError:[0m config missing\r\nexiting\r\n",
  ...over,
})

const WRITER = join(import.meta.dirname, "fixtures", "pty-exit-writer.ts")
const writeFromAnotherProcess = (name: string) =>
  new Promise<number | null>((resolve) =>
    spawn("bun", [WRITER, path, name, "20"], { stdio: "ignore" }).on("close", resolve),
  )

describe("pty exit store", () => {
  it("keeps requested closes across a respawn, distinct from signals and crashes", () => {
    recordPtyExit(endInfo({ reason: "rove-update", exit: { code: 0, signal: null, at: "2026-12-26T10:00:00Z" } }), path)
    forgetPtyExit("t1::tab-1", path)
    recordPtyExit(endInfo({ key: "t2", reason: "owner-stop" }), path)
    recordPtyExit(endInfo({ key: "t3", exit: { code: null, signal: "SIGTERM", at: "2026-12-26T10:00:01Z" } }), path)
    recordPtyExit(endInfo({ key: "t4" }), path)
    expect(readPtyExitRecords(path)).toMatchObject({
      "t1::tab-1#closed": { reason: "rove-update", tail: [] },
      "t2#closed": { reason: "owner-stop", tail: [] },
      t3: { reason: "external-signal" },
      t4: { reason: "engine-crash" },
    })
  })
  it("keeps every death when two processes record at the same time", async () => {
    expect(await Promise.all([writeFromAnotherProcess("host"), writeFromAnotherProcess("daemon")])).toEqual([0, 0])
    expect(Object.keys(readPtyExitRecords(path))).toHaveLength(40)
  })

  it("round-trips an abnormal exit with a plain-text tail", () => {
    recordPtyExit(endInfo(), path)
    const records = readPtyExitRecords(path)
    expect(records["t1::tab-1"]).toMatchObject({
      key: "t1::tab-1",
      pid: 4242,
      code: 1,
      signal: null,
      at: "2026-08-11T00:00:00.000Z",
    })
    expect(records["t1::tab-1"]?.tail).toEqual(["Error: config missing", "exiting"])
  })

  it("skips clean exits and the internal warm spare (no-noise rule)", () => {
    recordPtyExit(endInfo({ exit: { code: 0, signal: null, at: "2026-08-11T00:00:00.000Z" } }), path)
    recordPtyExit(endInfo({ key: "::spare", exit: { code: null, signal: "SIGTERM", at: "x" } }), path)
    expect(readPtyExitRecords(path)).toEqual({})
  })

  it("forgets a session's death records when it starts again, and leaves other sessions' alone", () => {
    recordPtyExit(endInfo(), path)
    recordPtyExit(endInfo({ key: "t1::tab-2" }), path)
    recordEngineExit({ key: "t1::tab-1", pid: 1, at: "2026-08-11T00:00:00.000Z", tail: "" }, path)
    forgetPtyExit("t1::tab-1", path)
    expect(Object.keys(readPtyExitRecords(path))).toEqual(["t1::tab-2"])
  })

  it("records a signal kill and an unknown cause (both nulls)", () => {
    recordPtyExit(endInfo({ exit: { code: null, signal: "SIGKILL", at: "t" } }), path)
    recordPtyExit(endInfo({ key: "t1::tab-2", exit: { code: null, signal: null, at: "t" } }), path)
    const records = readPtyExitRecords(path)
    expect(records["t1::tab-1"]?.signal).toBe("SIGKILL")
    expect(records["t1::tab-2"]).toMatchObject({ code: null, signal: null })
  })

  it("recovers the engine's exit code from the wrapper banner when the OS gave none", () => {
    recordPtyExit(
      endInfo({
        exit: { code: null, signal: "SIGKILL", at: "2026-08-11T00:00:00.000Z" },
        tail: "zsh: terminated  fakeengine hello\r\n  \u26a0 Engine exited (code 143). Check Settings.\r\n",
      }),
      path,
    )
    expect(readPtyExitRecords(path)["t1::tab-1"]).toMatchObject({ code: 143, signal: "SIGKILL", layer: "pty" })
  })

  it("never overrides a real wait-status code with the banner's", () => {
    recordPtyExit(
      endInfo({
        exit: { code: 2, signal: null, at: "2026-08-11T00:00:00.000Z" },
        tail: "  \u26a0 Engine exited (code 143). Check Settings.\r\n",
      }),
      path,
    )
    expect(readPtyExitRecords(path)["t1::tab-1"]?.code).toBe(2)
  })

  it("newest record per key wins, and the file caps at the 50 newest", () => {
    recordPtyExit(endInfo({ exit: { code: 1, signal: null, at: "2026-08-11T00:00:00.000Z" } }), path)
    recordPtyExit(endInfo({ exit: { code: 137, signal: null, at: "2026-08-11T01:00:00.000Z" } }), path)
    expect(readPtyExitRecords(path)["t1::tab-1"]?.code).toBe(137)

    for (let i = 0; i < 60; i++) {
      const at = `2026-08-12T00:00:${String(i).padStart(2, "0")}.000Z`
      recordPtyExit(endInfo({ key: `t2::tab-${i}`, exit: { code: 1, signal: null, at } }), path)
    }
    const records = readPtyExitRecords(path)
    expect(Object.keys(records).length).toBe(50)
    expect(records["t1::tab-1"]).toBeUndefined()
    expect(records["t2::tab-59"]).toBeDefined()
  })

  it("orders newest-first and stays a valid strict-weak ordering across ties", () => {
    const rec = (at: string) => ({ key: "k", pid: null, code: 1, signal: null, at, tail: [] })
    const older = rec("2026-08-11T00:00:00.000Z")
    const newer = rec("2026-08-11T01:00:00.000Z")
    expect(compareByExitAtDesc(newer, older)).toBeLessThan(0)
    expect(compareByExitAtDesc(older, newer)).toBeGreaterThan(0)
    expect(compareByExitAtDesc(rec("t"), rec("t"))).toBe(0)
    expect(compareByExitAtDesc(newer, newer)).toBe(0)
  })

  it("caps to the 50 newest even when the newest all share one timestamp", () => {
    const tied = "2026-08-12T00:00:00.000Z"
    recordPtyExit(endInfo({ key: "old::tab-1", exit: { code: 1, signal: null, at: "2026-08-11T00:00:00.000Z" } }), path)
    for (let i = 0; i < 50; i++) {
      recordPtyExit(endInfo({ key: `burst::tab-${i}`, exit: { code: 1, signal: null, at: tied } }), path)
    }
    const records = readPtyExitRecords(path)
    expect(Object.keys(records).length).toBe(50)
    expect(records["old::tab-1"]).toBeUndefined()
    expect(records["burst::tab-0"]).toBeDefined()
    expect(records["burst::tab-49"]).toBeDefined()
  })

  it("keeps 50 diagnostics even after more than 50 requested closes", () => {
    const reasons = ["owner-stop", "rove-replace", "rove-update"] as const
    for (let i = 0; i < 50; i++) {
      const exit = { code: i ? 1 : null, signal: i ? null : "SIGTERM", at: new Date(i).toISOString() }
      recordPtyExit(endInfo({ key: `failed::tab-${i}`, exit }), path)
    }
    for (let i = 0; i < 51; i++) {
      const exit = { code: 0, signal: null, at: new Date(100 + i).toISOString() }
      recordPtyExit(endInfo({ key: `closed::tab-${i}`, exit, reason: reasons[i % reasons.length] }), path)
    }
    const records = readPtyExitRecords(path)
    expect(records["failed::tab-0"]?.reason).toBe("external-signal")
    expect(records["failed::tab-1"]?.reason).toBe("engine-crash")
    expect(records["closed::tab-0#closed"]).toBeUndefined()
    expect(records["closed::tab-50#closed"]?.reason).toBe("rove-update")
    expect(Object.keys(records)).toHaveLength(100)
  })

  it("a corrupt or missing file reads as empty and recovers on next write", () => {
    expect(readPtyExitRecords(path)).toEqual({})
    writeFileSync(path, "{not json", "utf8")
    expect(readPtyExitRecords(path)).toEqual({})
    recordPtyExit(endInfo(), path)
    expect(readPtyExitRecords(path)["t1::tab-1"]).toBeDefined()
    expect(() => JSON.parse(readFileSync(path, "utf8"))).not.toThrow()
  })

  it("replaces the file by rename, so a concurrent reader never sees it truncated", () => {
    recordPtyExit(endInfo({ exit: { code: 1, signal: null, at: "2026-08-11T00:00:00.000Z" } }), path)
    const first = statSync(path).ino
    recordPtyExit(endInfo({ key: "t1::tab-2", exit: { code: 1, signal: null, at: "2026-08-11T01:00:00.000Z" } }), path)
    expect(statSync(path).ino).not.toBe(first)
    expect(readdirSync(dirname(path))).toEqual(["pty-exits.json"])
  })

  it("refuses to rewrite a store it could not READ, but still recovers a corrupt one", () => {
    const walled = join(mkdtempSync(join(tmpdir(), "rove-pty-exits-walled-")), "pty-exits.json")
    mkdirSync(walled)
    expect(() => recordPtyExit(endInfo(), walled)).toThrow(/unreadable/)
    expect(statSync(walled).isDirectory()).toBe(true)
  })

  it("records an input line the terminal wrapped whole", () => {
    recordPtyExit(endInfo({ cols: 21, tail: "$ run-the-long-comman \rd --flag\r\nfailed\r\n" }), path)
    expect(readPtyExitRecords(path)["t1::tab-1"]?.tail).toEqual(["$ run-the-long-command --flag", "failed"])
  })

  it("plainTail honors CR overwrites, drops trailing blanks, and bounds the tail", () => {
    expect(plainTail("progress 1%\rprogress 99%\r\ndone\r\n\r\n")).toEqual(["progress 99%", "done"])
    const many = Array.from({ length: 100 }, (_, i) => `line-${i}`).join("\n")
    const tail = plainTail(many)
    expect(tail.length).toBe(40)
    expect(tail[tail.length - 1]).toBe("line-99")
  })
})
