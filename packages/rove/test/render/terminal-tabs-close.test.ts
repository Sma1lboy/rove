import { afterEach, beforeEach, expect, test } from "bun:test"
import { terminalTabsKey } from "@sma1lboy/rove-client/tabs/terminal-tabs-persist.ts"
import type { TabsState } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { SharedTabs } from "@sma1lboy/rove-daemon/daemon/stores/tabs-ops.ts"
import { resetTabsSyncForTests } from "../../src/tui-react/workspace/tabs/tabs-sync"
import { closeOtherTaskTabs, closeTaskTab } from "../../src/tui-react/workspace/tabs/terminal-tabs-close"
import {
  tabActivationListeners,
  tabsByTask,
  takeTabClose,
} from "../../src/tui-react/workspace/tabs/terminal-tabs-shared"
import { type TabsSyncDaemon, attachTabsDaemon, flushTabs } from "../tui-react/tabs-sync-daemon"
import { isolateHome } from "./harness"

isolateHome()

function state(ids: readonly string[], activeId = ids[0] ?? "tab-1"): TabsState {
  return {
    tabs: ids.map((id, i) => ({ kind: "engine" as const, id, title: null, ordinal: i + 1, vendor: "claude" as const })),
    activeId,
    nextOrdinal: ids.length + 1,
  }
}

function fakeKv() {
  const store: Record<string, unknown> = {}
  const writes: string[] = []
  return {
    store,
    set(key: string, value: unknown) {
      writes.push(key)
      store[key] = value
    },
    writes,
  }
}

let daemon: TabsSyncDaemon | null = null

async function withDaemon(tasks: Record<string, TabsState>): Promise<TabsSyncDaemon> {
  daemon = await attachTabsDaemon(tasks as unknown as Record<string, SharedTabs>)
  return daemon
}

const ids = (s: { tabs: readonly { id: string }[] } | null | undefined) => s?.tabs.map((tab) => tab.id)

function claimingCloses(taskId: string, close: () => void): string[] {
  const claimed: string[] = []
  const listener = () => {
    const id = takeTabClose(taskId)
    if (id) claimed.push(id)
  }
  tabActivationListeners.add(listener)
  try {
    close()
  } finally {
    tabActivationListeners.delete(listener)
  }
  return claimed
}

beforeEach(() => resetTabsSyncForTests())

afterEach(() => {
  daemon?.detach()
  daemon = null
})

test("no mounted owner: the background path writes the view and the daemon, never the kv", async () => {
  const { tabs } = await withDaemon({ t1: state(["tab-1", "tab-2"]) })
  const kv = fakeKv()

  expect(closeTaskTab(kv, "t1", "tab-2")).toBe(true)

  expect(ids(tabsByTask.get("t1"))).toEqual(["tab-1"])
  await flushTabs()
  expect(ids(tabs("t1"))).toEqual(["tab-1"])
  expect(ids(tabsByTask.get("t1"))).toEqual(["tab-1"])
  expect(kv.writes).toEqual([])
})

test("closing the ACTIVE tab moves activeId to a surviving one", async () => {
  await withDaemon({ t1: state(["tab-1", "tab-2"], "tab-2") })
  expect(closeTaskTab(fakeKv(), "t1", "tab-2")).toBe(true)
  await flushTabs()
  expect(tabsByTask.get("t1")?.activeId).toBe("tab-1")
})

test("a mounted owner claims the request, and the background write does NOT also run", async () => {
  const { store } = await withDaemon({ t1: state(["tab-1", "tab-2"]) })
  const before = tabsByTask.get("t1")
  const daemonBefore = store.get("t1")
  const claimed = claimingCloses("t1", () => expect(closeTaskTab(fakeKv(), "t1", "tab-2")).toBe(true))

  expect(claimed).toEqual(["tab-2"])
  await flushTabs()
  expect(tabsByTask.get("t1")).toBe(before)
  expect(store.get("t1")).toEqual(daemonBefore)
})

test("the last tab closes, leaving the task empty", async () => {
  const { tabs } = await withDaemon({ t1: state(["tab-1"]) })
  expect(closeTaskTab(fakeKv(), "t1", "tab-1")).toBe(true)
  await flushTabs()
  expect(tabsByTask.get("t1")?.tabs).toHaveLength(0)
  expect(tabs("t1")?.tabs).toHaveLength(0)
})

test("an unknown task reports failure", async () => {
  await withDaemon({})
  expect(closeTaskTab(fakeKv(), "never-mounted", "tab-1")).toBe(false)
})

test("once the daemon's tabs loaded, a stale state.json snapshot is not consulted", async () => {
  const { tabs } = await withDaemon({ t1: state(["tab-1", "tab-2"]) })
  const kv = fakeKv()
  kv.store[terminalTabsKey("t1")] = state(["tab-1"])
  expect(closeTaskTab(kv, "t1", "tab-2")).toBe(true)
  await flushTabs()
  expect(ids(tabs("t1"))).toEqual(["tab-1"])
  expect(kv.writes).toEqual([])
})

test("a mounted task does not claim a tab id it does not have", async () => {
  await withDaemon({ t1: state(["tab-1"]) })
  const claimed = claimingCloses("t1", () => expect(closeTaskTab(fakeKv(), "t1", "tab-9")).toBe(false))
  expect(claimed).toEqual([])
})

test("before the daemon's tabs arrive, a task with only a restart snapshot still closes (in the view)", () => {
  const kv = fakeKv()
  kv.store[terminalTabsKey("t9")] = state(["tab-1", "tab-2"])
  expect(closeTaskTab(kv, "t9", "tab-1")).toBe(true)
  expect(ids(tabsByTask.get("t9"))).toEqual(["tab-2"])
  expect(kv.writes).toEqual([])
})

test("closing the other tabs keeps only the named one, active, in the view and the daemon", async () => {
  const { tabs } = await withDaemon({ t1: state(["tab-1", "tab-2", "tab-3"], "tab-1") })
  const kv = fakeKv()
  expect(closeOtherTaskTabs(kv, "t1", "tab-2")).toBe(2)
  await flushTabs()
  expect(ids(tabsByTask.get("t1"))).toEqual(["tab-2"])
  expect(tabsByTask.get("t1")?.activeId).toBe("tab-2")
  expect(ids(tabs("t1"))).toEqual(["tab-2"])
  expect(kv.writes).toEqual([])
})

test("closing the other tabs of a stale tab id closes nothing", async () => {
  const { tabs } = await withDaemon({ t1: state(["tab-1", "tab-2"]) })
  expect(closeOtherTaskTabs(fakeKv(), "t1", "tab-9")).toBe(0)
  await flushTabs()
  expect(ids(tabsByTask.get("t1"))).toEqual(["tab-1", "tab-2"])
  expect(ids(tabs("t1"))).toEqual(["tab-1", "tab-2"])
})
