/** @jsxImportSource @opentui/react */

import { afterEach, beforeEach, describe, expect, it, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { useCallback, useEffect, useState } from "react"
import {
  type WorktreeGoneEvent,
  useWorkspaceSelection,
} from "../../src/tui-react/workspace/hooks/use-workspace-selection"
import { resetTabsSyncForTests } from "../../src/tui-react/workspace/tabs/tabs-sync"
import { tabsByTask } from "../../src/tui-react/workspace/tabs/terminal-tabs-shared"
import { type TabsSyncDaemon, attachTabsDaemon, untilDaemon } from "../tui-react/tabs-sync-daemon"
import { act, renderComponent } from "./harness"

function task(id: string, worktreePath: string): Task {
  return {
    id: toTaskId(id),
    title: `work on ${id}`,
    repo: "/repos/rove",
    branch: `feat/${id}`,
    worktreePath,
    kind: "task",
    status: "in_progress",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
  }
}

function mockOrchestrator() {
  const activeCell = createStateCell<string | null>(null)
  return {
    activeTaskSignal: () => activeCell,
    setActiveTask: () => Promise.resolve(),
    ensureWorktree: () => Promise.resolve(),
    reportUiEvent: () => {},
  } as unknown as RemoteOrchestrator
}

function Probe(props: {
  kv: { store: Record<string, unknown>; set: (key: string, value: unknown) => void }
  onGone: (event: WorktreeGoneEvent) => void
  onReady: (removeWorktree: () => void) => void
}) {
  const [worktreePath, setWorktreePath] = useState("/wt/alpha")
  useWorkspaceSelection({
    orch: mockOrchestrator(),
    tasks: [task("alpha", worktreePath)],
    narrow: false,
    focusWorkspace: () => {},
    kv: props.kv,
    notifyWorktreeGone: props.onGone,
  })
  useEffect(() => {
    props.onReady(() => setWorktreePath(""))
  }, [props.onReady])
  return null
}

function Harness(props: {
  kv: { store: Record<string, unknown>; set: (key: string, value: unknown) => void }
  onGone: (event: WorktreeGoneEvent) => void
  onReady: (removeWorktree: () => void) => void
}) {
  const onGone = useCallback(props.onGone, [])
  const onReady = useCallback(props.onReady, [])
  return <Probe kv={props.kv} onGone={onGone} onReady={onReady} />
}

let daemon: TabsSyncDaemon

beforeEach(async () => {
  resetTabsSyncForTests()
  daemon = await attachTabsDaemon({
    alpha: {
      tabs: [
        { kind: "engine", id: "tab-1", title: null, ordinal: 1 },
        { kind: "engine", id: "tab-2", title: null, ordinal: 2 },
      ],
      activeId: "tab-1",
      nextOrdinal: 3,
    },
  })
})

const priorHome = process.env.ROVE_HOME_DIR
afterEach(() => {
  daemon.detach()
  if (priorHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = priorHome
})

async function vanish(): Promise<{ events: WorktreeGoneEvent[]; writes: string[] }> {
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-wt-gone-"))
  const store: Record<string, unknown> = {}
  const writes: string[] = []
  const kv = {
    store,
    set: (key: string, value: unknown) => {
      writes.push(key)
      if (value === undefined) delete store[key]
      else store[key] = value
    },
  }
  const events: WorktreeGoneEvent[] = []

  let removeWorktree: (() => void) | null = null
  await renderComponent(
    <Harness
      kv={kv}
      onGone={(e) => events.push(e)}
      onReady={(fn) => {
        removeWorktree = fn
      }}
    />,
    { width: 46, height: 10 },
  )
  await act(async () => {})
  expect(events).toEqual([])
  expect(tabsByTask.get("alpha")?.tabs).toHaveLength(2)

  await act(async () => removeWorktree?.())
  return { events, writes }
}

describe("a worktree vanishing under a live task", () => {
  it("reports the dropped tabs instead of closing them silently", async () => {
    const { events, writes } = await vanish()

    expect(tabsByTask.has("alpha")).toBe(false)
    expect(events.length).toBe(1)
    expect(events[0].taskId).toBe("alpha")
    expect(events[0].title).toBe("work on alpha")
    expect(events[0].branch).toBe("feat/alpha")
    expect(events[0].closed).toBe(2)
    expect(writes.filter((key) => key.startsWith("terminalTabs."))).toEqual([])
  })

  test("the daemon drops the vanished worktree's tabs too", async () => {
    await vanish()
    await untilDaemon(() => daemon.tabs("alpha") === undefined)
    expect(daemon.tabs("alpha")).toBeUndefined()
  })
})
