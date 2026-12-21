import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { patchStateFile } from "@sma1lboy/rove-core/state/store.ts"
import type { UiPrefsPayload } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { type ChannelEvent, DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import {
  defaultUiPrefsStatePath,
  readUiPrefsFromStateFile,
  startUiPrefsWatcher,
} from "@sma1lboy/rove-daemon/daemon/runtime/ui-prefs-watcher.ts"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

let tmpHome: string
let statePath: string
let savedHomeDir: string | undefined
let bus: DaemonEventBus
let events: UiPrefsPayload[]
let stop: (() => void) | null

beforeEach(() => {
  tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "rove-uiprefs-"))
  savedHomeDir = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = tmpHome
  statePath = defaultUiPrefsStatePath(tmpHome)
  bus = new DaemonEventBus()
  events = []
  bus.onPublish((event: ChannelEvent) => {
    if (event.channel === "ui-prefs") events.push(event.payload as UiPrefsPayload)
  })
  stop = null
})

afterEach(() => {
  stop?.()
  vi.useRealTimers()
  // biome-ignore lint/performance/noDelete: env cleanup must fully unset when the var was unset before the test (assigning undefined leaves it as the string "undefined"). Same pattern as test/state/store.test.ts.
  if (savedHomeDir === undefined) delete process.env.ROVE_HOME_DIR
  else process.env.ROVE_HOME_DIR = savedHomeDir
  try {
    fs.rmSync(tmpHome, { recursive: true, force: true })
  } catch {}
})

function settle(): void {
  vi.advanceTimersByTime(1_000)
}

describe("readUiPrefsFromStateFile", () => {
  test("corrupt JSON yields defaults instead of throwing (State Store corrupt-file policy)", () => {
    fs.mkdirSync(path.dirname(statePath), { recursive: true })
    fs.writeFileSync(statePath, "{not json", "utf8")
    expect(readUiPrefsFromStateFile(statePath)).toEqual({
      theme: null,
      themeLight: null,
      themeDark: null,
      themeMode: null,
      transparentBackground: true,
      focusAccent: null,
      locale: "en",
      sortMode: "default",
      keysCollapsed: false,
      projectFilter: null,
    })
  })

  test("reads tasksPane.projectFilter; only a non-empty string is kept", () => {
    patchStateFile({ "tasksPane.projectFilter": "/repo/rove" })
    expect(readUiPrefsFromStateFile(statePath).projectFilter).toBe("/repo/rove")
    patchStateFile({ "tasksPane.projectFilter": "" })
    expect(readUiPrefsFromStateFile(statePath).projectFilter).toBeNull()
  })

  test("mirrors locale verbatim (UI-neutral); empty/missing falls back to en", () => {
    patchStateFile({ locale: "zh" })
    expect(readUiPrefsFromStateFile(statePath).locale).toBe("zh")
    patchStateFile({ locale: "klingon" })
    expect(readUiPrefsFromStateFile(statePath).locale).toBe("klingon")
    patchStateFile({ locale: "" })
    expect(readUiPrefsFromStateFile(statePath).locale).toBe("en")
  })
})

describe("startUiPrefsWatcher", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  test("publishes the current prefs immediately so late subscribers can replay", () => {
    patchStateFile({ activeTheme: "dracula", focusAccent: "info" })
    stop = startUiPrefsWatcher(bus, { statePath, debounceMs: 25 })
    expect(events).toEqual([
      {
        theme: "dracula",
        themeLight: null,
        themeDark: null,
        themeMode: null,
        transparentBackground: true,
        focusAccent: "info",
        locale: "en",
        sortMode: "default",
        keysCollapsed: false,
        projectFilter: null,
      },
    ])
    expect(bus.snapshot().find((e) => e.channel === "ui-prefs")?.payload).toEqual(events[0])
  })

  test("a State-Store write (tmp+rename) is seen and published; unchanged values are not re-published", () => {
    stop = startUiPrefsWatcher(bus, { statePath, debounceMs: 25 })
    expect(events).toHaveLength(1)

    patchStateFile({ activeTheme: "tokyonight", transparentBackground: true })
    settle()
    expect(events).toHaveLength(2)
    expect(events[1]).toEqual({
      theme: "tokyonight",
      themeLight: null,
      themeDark: null,
      themeMode: null,
      transparentBackground: true,
      focusAccent: null,
      locale: "en",
      sortMode: "default",
      keysCollapsed: false,
      projectFilter: null,
    })

    patchStateFile({ lastSelectedVendor: "codex" })
    patchStateFile({ activeTheme: "tokyonight", transparentBackground: true })
    settle()
    expect(events).toHaveLength(2)

    patchStateFile({ focusAccent: "success" })
    settle()
    expect(events).toHaveLength(3)
    expect(events[2]).toEqual({
      theme: "tokyonight",
      themeLight: null,
      themeDark: null,
      themeMode: null,
      transparentBackground: true,
      focusAccent: "success",
      locale: "en",
      sortMode: "default",
      keysCollapsed: false,
      projectFilter: null,
    })
  })

  test("stop() ends delivery", () => {
    stop = startUiPrefsWatcher(bus, { statePath, debounceMs: 25 })
    stop()
    stop = null
    patchStateFile({ activeTheme: "nord" })
    settle()
    expect(events).toHaveLength(1)
  })
})
