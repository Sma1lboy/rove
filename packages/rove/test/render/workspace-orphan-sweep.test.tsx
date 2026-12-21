/** @jsxImportSource @opentui/react */

import { afterEach, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { type TabsSnapshotKv, terminalTabsKey } from "@sma1lboy/rove-client/tabs/terminal-tabs-persist.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { useEffect, useState } from "react"
import { useWorkspaceSelection } from "../../src/tui-react/workspace/hooks/use-workspace-selection"
import { act, renderComponent } from "./harness"

function task(id: string): Task {
  return {
    id: toTaskId(id),
    title: id,
    repo: "/repos/rove",
    branch: `feat/${id}`,
    worktreePath: `/wt/${id}`,
    kind: "task",
    status: "in_progress",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
  }
}

function fakeKv(initial: Record<string, unknown> = {}): TabsSnapshotKv & { writes: string[] } {
  const store: Record<string, unknown> = { ...initial }
  const writes: string[] = []
  return {
    store,
    writes,
    set(key, value) {
      writes.push(key)
      if (value === undefined) delete store[key]
      else store[key] = value
    },
  }
}

const tabsWrites = (kv: { writes: string[] }) => kv.writes.filter((key) => key.startsWith("terminalTabs."))

function mockOrchestrator(): RemoteOrchestrator {
  return {
    activeTaskSignal: () => createStateCell<string | null>(null),
    setActiveTask: () => Promise.resolve(),
    ensureWorktree: () => Promise.resolve(),
    reportUiEvent: () => {},
  } as unknown as RemoteOrchestrator
}

let setTasksList: (tasks: Task[]) => void = () => {}

function Probe(props: { orch: RemoteOrchestrator; kv: TabsSnapshotKv; initial: Task[] }) {
  const [tasks, setTasks] = useState(props.initial)
  useEffect(() => {
    setTasksList = setTasks
  }, [])
  useWorkspaceSelection({
    orch: props.orch,
    tasks,
    narrow: false,
    focusWorkspace: () => {},
    kv: props.kv,
  })
  return null
}

const savedHome = process.env.ROVE_HOME_DIR
afterEach(() => {
  if (savedHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = savedHome
})

test("a task deleted by a sibling client leaves its tabs record to the daemon — the TUI writes no tabs key", async () => {
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-orphan-sweep-"))
  const kv = fakeKv({
    [terminalTabsKey("alpha")]: { tabs: [] },
    [terminalTabsKey("bravo")]: { tabs: [] },
  })
  await renderComponent(<Probe orch={mockOrchestrator()} kv={kv} initial={[task("alpha"), task("bravo")]} />, {
    width: 80,
    height: 24,
  })
  await act(async () => {})

  await act(async () => {
    setTasksList([task("alpha")])
  })
  await act(async () => {
    setTasksList([task("alpha")])
  })
  expect(tabsWrites(kv)).toEqual([])
  expect(kv.store[terminalTabsKey("alpha")]).toEqual({ tabs: [] })
})

test("an empty task list writes no tabs key either", async () => {
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-orphan-sweep-empty-"))
  const kv = fakeKv({
    [terminalTabsKey("alpha")]: { tabs: [] },
  })
  await renderComponent(<Probe orch={mockOrchestrator()} kv={kv} initial={[]} />, { width: 80, height: 24 })
  await act(async () => {
    setTasksList([])
  })
  expect(tabsWrites(kv)).toEqual([])
  expect(kv.store[terminalTabsKey("alpha")]).toEqual({ tabs: [] })
})
