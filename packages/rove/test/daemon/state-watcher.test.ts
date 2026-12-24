import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { patchStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { startStateWatcher } from "@sma1lboy/rove-daemon/daemon/runtime/state-watcher.ts"
import { defaultUiPrefsStatePath } from "@sma1lboy/rove-daemon/daemon/runtime/ui-prefs-watcher.ts"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

let home: string
let savedHome: string | undefined
let stop: (() => void) | null = null
let pushes: Array<Record<string, unknown>>
let bus: DaemonEventBus

beforeEach(() => {
  vi.useFakeTimers()
  home = fs.mkdtempSync(path.join(os.tmpdir(), "rove-state-watch-"))
  savedHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = home
  bus = new DaemonEventBus()
  pushes = []
  bus.onPublish((event) => {
    if (event.channel === "state") pushes.push((event.payload as { state: Record<string, unknown> }).state)
  })
})

afterEach(() => {
  stop?.()
  vi.useRealTimers()
  if (savedHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = savedHome
  fs.rmSync(home, { recursive: true, force: true })
})

test("another process's write reaches subscribers without the unpublished keys, and a no-op write publishes nothing", () => {
  patchStateFile({ savedRepos: ["/a"], "terminalTabs.t1": { tabs: [] }, "lastActive.taskId": "t1" })
  stop = startStateWatcher(bus, defaultUiPrefsStatePath(home), 25)
  expect(pushes).toEqual([{ savedRepos: ["/a"] }])

  patchStateFile({ savedRepos: ["/a", "/b"], machines: { box: { host: "box" } } })
  vi.advanceTimersByTime(1_000)
  expect(pushes).toHaveLength(2)
  expect(pushes[1]).toEqual({ savedRepos: ["/a", "/b"], machines: { box: { host: "box" } } })

  patchStateFile({ "terminalTabs.t1": { tabs: [{ id: "tab-1" }] }, "lastActive.taskId": "t2" })
  vi.advanceTimersByTime(1_000)
  expect(pushes).toHaveLength(2)
})
