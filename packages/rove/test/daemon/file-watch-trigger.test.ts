import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { startFileWatchTrigger } from "@sma1lboy/rove-daemon/daemon/automations/file-watch-trigger.ts"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

const SETTLE_MS = 300

let tmpDir: string
let filePath: string
let stop: (() => void) | null

beforeEach(() => {
  vi.useFakeTimers()
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rove-fwt-"))
  filePath = path.join(tmpDir, "state.json")
  stop = null
})

afterEach(() => {
  stop?.()
  stop = null
  vi.useRealTimers()
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

function watch(opts: { debounceMs: number; matchBasenames?: string[] }): { triggers: () => number } {
  let triggers = 0
  stop = startFileWatchTrigger({
    filePath,
    ...opts,
    onTrigger: () => {
      triggers += 1
    },
    onError: (err) => {
      throw err
    },
  })
  return { triggers: () => triggers }
}

describe("startFileWatchTrigger", () => {
  test("fires on a matching file add and on a later change", () => {
    const w = watch({ debounceMs: 25 })

    fs.writeFileSync(filePath, "{}", "utf8")
    vi.advanceTimersByTime(SETTLE_MS)
    expect(w.triggers()).toBe(1)

    fs.writeFileSync(filePath, '{"x":1}', "utf8")
    vi.advanceTimersByTime(SETTLE_MS)
    expect(w.triggers()).toBe(2)
  })

  test("survives an atomic tmp+rename swap (stamps the path, not the inode)", () => {
    const w = watch({ debounceMs: 25 })
    const tmp = path.join(tmpDir, "state.json.tmp")
    const swap = (body: string): void => {
      fs.writeFileSync(tmp, body, "utf8")
      fs.renameSync(tmp, filePath)
    }

    swap("{}")
    vi.advanceTimersByTime(SETTLE_MS)
    expect(w.triggers()).toBe(1)

    swap('{"x":2}')
    vi.advanceTimersByTime(SETTLE_MS)
    expect(w.triggers()).toBe(2)
  })

  test("ignores siblings that don't match the watched basename(s)", () => {
    const w = watch({ debounceMs: 25, matchBasenames: ["alias.json"] })

    fs.writeFileSync(path.join(tmpDir, "unrelated.txt"), "noise", "utf8")
    vi.advanceTimersByTime(SETTLE_MS)
    expect(w.triggers()).toBe(0)

    fs.writeFileSync(path.join(tmpDir, "alias.json"), "{}", "utf8")
    vi.advanceTimersByTime(SETTLE_MS)
    expect(w.triggers()).toBe(1)
  })

  test("debounces changes seen across several polls into a single trigger", () => {
    const w = watch({ debounceMs: 500 })

    fs.writeFileSync(filePath, "1", "utf8")
    vi.advanceTimersByTime(200)
    fs.writeFileSync(filePath, "22", "utf8")
    vi.advanceTimersByTime(200)
    fs.writeFileSync(filePath, "333", "utf8")
    vi.advanceTimersByTime(200)
    expect(w.triggers()).toBe(0)

    vi.advanceTimersByTime(1_000)
    expect(w.triggers()).toBe(1)
  })

  test("two triggers on one file both fire, and stopping one leaves the other firing", () => {
    const first = watch({ debounceMs: 25 })
    const stopFirst = stop
    const second = watch({ debounceMs: 25 })

    fs.writeFileSync(filePath, "{}", "utf8")
    vi.advanceTimersByTime(SETTLE_MS)
    expect([first.triggers(), second.triggers()]).toEqual([1, 1])

    stopFirst?.()
    fs.writeFileSync(filePath, '{"x":1}', "utf8")
    vi.advanceTimersByTime(SETTLE_MS)
    expect([first.triggers(), second.triggers()]).toEqual([1, 2])
  })

  test("stop() clears a pending debounce and the poll — no triggers after stop", () => {
    const w = watch({ debounceMs: 25 })
    fs.writeFileSync(filePath, "{}", "utf8")
    vi.advanceTimersByTime(SETTLE_MS)
    expect(w.triggers()).toBe(1)

    fs.writeFileSync(filePath, '{"x":9}', "utf8")
    vi.advanceTimersByTime(100)
    stop?.()
    vi.advanceTimersByTime(1_000)
    expect(w.triggers()).toBe(1)
    expect(vi.getTimerCount()).toBe(0)

    stop?.()
  })
})
