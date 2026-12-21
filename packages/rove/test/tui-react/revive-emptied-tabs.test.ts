import { terminalTabsKey } from "@sma1lboy/rove-client/tabs/terminal-tabs-persist.ts"
import type { TabsState } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { SharedTabs } from "@sma1lboy/rove-daemon/daemon/stores/tabs-ops.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { resetTabsSyncForTests } from "../../src/tui-react/workspace/tabs/tabs-sync.ts"
import { reviveEmptiedTabs, tabsByTask } from "../../src/tui-react/workspace/tabs/terminal-tabs-shared.ts"
import { type TabsSyncDaemon, attachTabsDaemon, flushTabs } from "./tabs-sync-daemon.ts"

function fakeKv(store: Record<string, unknown> = {}) {
  const writes: string[] = []
  return {
    store,
    writes,
    set(key: string, value: unknown) {
      writes.push(key)
      store[key] = value
    },
  }
}

const TASK = "task-1"

let daemon: TabsSyncDaemon | null = null

async function withDaemon(state?: TabsState): Promise<TabsSyncDaemon> {
  daemon = await attachTabsDaemon(state ? { [TASK]: state as unknown as SharedTabs } : {})
  return daemon
}

beforeEach(() => {
  resetTabsSyncForTests()
})

afterEach(() => {
  daemon?.detach()
  daemon = null
})

describe("reviveEmptiedTabs", () => {
  it("reopens an emptied task as the kind of tab that was closed", async () => {
    const { tabs } = await withDaemon({ tabs: [], activeId: "tab-1", nextOrdinal: 2, reopenAs: { kind: "command" } })
    const kv = fakeKv()

    expect(reviveEmptiedTabs(kv, TASK, "/bin/zsh")).toBe(true)
    const revived = tabsByTask.get(TASK)
    expect(revived?.tabs).toHaveLength(1)
    expect(revived?.tabs[0]?.kind).toBe("command")
    await flushTabs()
    expect(tabs(TASK)?.tabs.map((tab) => tab.kind)).toEqual(["command"])
    expect(kv.writes).toEqual([])
  })

  it("reopens a pre-reopenAs record as a default engine tab", async () => {
    const { tabs } = await withDaemon({ tabs: [], activeId: "tab-1", nextOrdinal: 2 })

    expect(reviveEmptiedTabs(fakeKv(), TASK, "/bin/zsh")).toBe(true)
    expect(tabsByTask.get(TASK)?.tabs[0]?.kind).toBe("engine")
    await flushTabs()
    expect(tabs(TASK)?.tabs.map((tab) => tab.kind)).toEqual(["engine"])
  })

  it.each<[string, TabsState | undefined, string, number]>([
    ["emptied", { tabs: [], activeId: "tab-3", nextOrdinal: 4, reopenAs: { kind: "command" } }, "tab-4", 4],
    ["never-opened", undefined, "tab-1", 1],
  ])("pins the chooser engine and command for a %s task", async (_path, seed, id, ordinal) => {
    const { tabs } = await withDaemon(seed)
    const kv = fakeKv()
    expect(reviveEmptiedTabs(kv, TASK, "/bin/zsh", { vendor: "codex", engineCommand: "codex" })).toBe(true)
    const expected = [{ kind: "engine", id, ordinal, title: null, vendor: "codex", engineCommand: "codex" }]
    expect(tabsByTask.get(TASK)?.tabs).toEqual(expected)
    await flushTabs()
    expect(tabs(TASK)?.tabs).toEqual(expected)
    expect(tabsByTask.get(TASK)?.tabs).toEqual(expected)
    expect(tabs(TASK)?.reopenAs).toBeUndefined()
    expect(kv.writes).toEqual([])
  })

  it("leaves a task that still has tabs alone", async () => {
    const live: TabsState = {
      tabs: [{ kind: "engine", id: "tab-1", title: null, ordinal: 1 }],
      activeId: "tab-1",
      nextOrdinal: 2,
    }
    const { tabs } = await withDaemon(live)

    expect(reviveEmptiedTabs(fakeKv(), TASK, "/bin/zsh")).toBe(false)
    expect(tabs(TASK)?.tabs.map((tab) => tab.id)).toEqual(["tab-1"])
  })

  it("leaves a task that has NEVER opened tabs alone", async () => {
    const { tabs } = await withDaemon()

    expect(reviveEmptiedTabs(fakeKv(), TASK, "/bin/zsh")).toBe(false)
    expect(tabsByTask.has(TASK)).toBe(false)
    expect(tabs(TASK)).toBeUndefined()
  })

  it("once the daemon's tabs loaded, ignores a stale state.json snapshot", async () => {
    const { tabs } = await withDaemon({
      tabs: [{ kind: "engine", id: "tab-9", title: null, ordinal: 9 }],
      activeId: "tab-9",
      nextOrdinal: 10,
    })
    const kv = fakeKv({ [terminalTabsKey(TASK)]: { tabs: [], activeId: "tab-1", nextOrdinal: 2 } })

    expect(reviveEmptiedTabs(kv, TASK, "/bin/zsh")).toBe(false)
    expect(tabsByTask.get(TASK)?.tabs[0]?.id).toBe("tab-9")
    expect(tabs(TASK)?.tabs.map((tab) => tab.id)).toEqual(["tab-9"])
  })

  it("before the daemon's tabs arrive, revives from the state.json snapshot without writing it", () => {
    const kv = fakeKv({ [terminalTabsKey(TASK)]: { tabs: [], activeId: "tab-1", nextOrdinal: 2 } })

    expect(reviveEmptiedTabs(kv, TASK, "/bin/zsh")).toBe(true)
    expect(tabsByTask.get(TASK)?.tabs.map((tab) => tab.id)).toEqual(["tab-2"])
    expect(kv.writes).toEqual([])
  })
})
