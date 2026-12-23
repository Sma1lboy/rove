/** @jsxImportSource @opentui/react */

import { afterEach, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { writeLastActiveTaskId } from "@sma1lboy/rove-core/state/sidebar/last-active.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { useState } from "react"
import { useWorkspaceSelection } from "../../src/tui-react/workspace/hooks/use-workspace-selection"
import { act, renderComponent } from "./harness"

function task(id: string, over: Partial<Task> = {}): Task {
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
    ...over,
  }
}

const KV = { store: {}, set: () => {} }
const priorHome = process.env.ROVE_HOME_DIR
afterEach(() => {
  if (priorHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = priorHome
})

test("archiving the open task leaves nothing selected; opening an archived one keeps it", async () => {
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-archive-select-"))
  const active = createStateCell<string | null>("alpha")
  const orch = {
    activeTaskSignal: () => active,
    setActiveTask: (id: string) => {
      active.set(id)
      return Promise.resolve()
    },
    ensureWorktree: () => Promise.resolve(),
    reportUiEvent: () => {},
  } as unknown as RemoteOrchestrator
  let setTasks: (tasks: Task[]) => void = () => {}
  let selectTask: (id: string) => void = () => {}
  let selectedId = null as string | null
  let left = 0
  function Probe() {
    const [tasks, set] = useState<Task[]>([task("alpha"), task("bravo", { updatedAt: "2026-08-02T00:00:00.000Z" })])
    setTasks = set
    const selection = useWorkspaceSelection({
      orch,
      tasks,
      narrow: false,
      focusWorkspace: () => {},
      kv: KV,
      onSelectedLeft: () => left++,
    })
    selectTask = selection.selectTask
    selectedId = selection.selectedId
    return null
  }
  await renderComponent(<Probe />, { width: 40, height: 6 })
  await act(async () => {})
  expect(selectedId).toBe("alpha")

  await act(async () =>
    setTasks([task("alpha", { archived: true }), task("bravo", { updatedAt: "2026-08-02T00:00:00.000Z" })]),
  )
  expect(selectedId).toBeNull()
  expect(left).toBe(1)

  await act(async () => selectTask("alpha"))
  expect(selectedId).toBe("alpha")
})

test("with no session left open, startup picks the newest one that is not archived", async () => {
  const home = mkdtempSync(join(tmpdir(), "rove-archive-boot-"))
  process.env.ROVE_HOME_DIR = home
  const tasks = [
    task("older"),
    task("live", { updatedAt: "2026-08-02T00:00:00.000Z" }),
    task("put-away", { archived: true, updatedAt: "2026-08-03T00:00:00.000Z" }),
  ]
  const boot = async (activeId: string | null = null): Promise<string | null> => {
    const active = createStateCell<string | null>(activeId)
    let selectedId: string | null = null
    function Probe() {
      const orch = { activeTaskSignal: () => active, setActiveTask: async () => {}, reportUiEvent: () => {} }
      selectedId = useWorkspaceSelection({
        orch: orch as unknown as RemoteOrchestrator,
        tasks,
        narrow: false,
        focusWorkspace: () => {},
        kv: KV,
      }).selectedId
      return null
    }
    const view = await renderComponent(<Probe />, { width: 40, height: 6 })
    await act(async () => {})
    await view.frame()
    view.destroy()
    return selectedId
  }
  expect(await boot()).toBe("live")
  writeLastActiveTaskId("put-away")
  expect(await boot()).toBe("live")
  writeLastActiveTaskId("older")
  expect(await boot()).toBe("older")
  expect(await boot("put-away")).toBe("put-away")
})
