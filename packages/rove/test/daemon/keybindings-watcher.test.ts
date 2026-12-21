import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { type ChannelEvent, DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import {
  defaultKeybindingsPath,
  startKeybindingsWatcher,
} from "@sma1lboy/rove-daemon/daemon/runtime/keybindings-watcher.ts"
import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { pokeUntil } from "./fs-watch-helpers.ts"

let tmpHome: string
let filePath: string
let savedHomeDir: string | undefined
let bus: DaemonEventBus
let revs: number[]
let stop: (() => void) | null

beforeEach(() => {
  tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "rove-keybinds-"))
  savedHomeDir = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = tmpHome
  filePath = defaultKeybindingsPath(tmpHome)
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  bus = new DaemonEventBus()
  revs = []
  bus.onPublish((event: ChannelEvent) => {
    if (event.channel === "keybindings") revs.push((event.payload as { rev: number }).rev)
  })
  stop = null
})

afterEach(() => {
  stop?.()
  // biome-ignore lint/performance/noDelete: env cleanup must fully unset when the var was unset before the test. Same pattern as ui-prefs-watcher.test.ts.
  if (savedHomeDir === undefined) delete process.env.ROVE_HOME_DIR
  else process.env.ROVE_HOME_DIR = savedHomeDir
  try {
    fs.rmSync(tmpHome, { recursive: true, force: true })
  } catch {}
})

describe("startKeybindingsWatcher", () => {
  test("publishes an initial rev immediately so late subscribers can replay", () => {
    stop = startKeybindingsWatcher(bus, { path: filePath, debounceMs: 25 })
    expect(revs).toEqual([0])
    expect(bus.snapshot().find((e) => e.channel === "keybindings")?.payload).toEqual({ rev: 0 })
  })

  test("a write to keybindings.yaml bumps the rev; the watcher survives rename writes", async () => {
    stop = startKeybindingsWatcher(bus, { path: filePath, debounceMs: 25 })
    expect(revs).toEqual([0])

    const tmp = `${filePath}.tmp`
    await pokeUntil(
      () => revs.length >= 2,
      () => {
        fs.writeFileSync(tmp, "chat.fork.new: ctrl+g\n", "utf8")
        fs.renameSync(tmp, filePath)
      },
    )

    const afterRename = revs.length
    await pokeUntil(
      () => revs.length > afterRename,
      () => fs.writeFileSync(filePath, "chat.fork.new: ctrl+y\n", "utf8"),
    )
    expect(revs).toEqual(revs.map((_, i) => i))
  })

  test("debounceMs <= 0 disables the watcher entirely (no publish, no-op stop)", () => {
    stop = startKeybindingsWatcher(bus, { path: filePath, debounceMs: 0 })
    expect(revs).toHaveLength(0)
    stop()
    stop = null
  })
})
