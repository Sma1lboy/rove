/** @jsxImportSource @opentui/react */

import { afterEach, describe, expect, it } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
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

function mockOrchestrator(activeCell: ReturnType<typeof createStateCell<string | null>>) {
  const published: string[] = []
  const orch = {
    activeTaskSignal: () => activeCell,
    setActiveTask: (id: string) => {
      published.push(id)
      activeCell.set(id)
      return Promise.resolve()
    },
    ensureWorktree: () => Promise.resolve(),
    reportUiEvent: () => {},
  } as unknown as RemoteOrchestrator
  return { orch, published }
}

const KV = { store: {}, set: () => {} }
const priorHome = process.env.ROVE_HOME_DIR
afterEach(() => {
  if (priorHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = priorHome
})

function Probe(props: {
  orch: RemoteOrchestrator
  tasks: readonly Task[]
  onReady: (selectTask: (id: string) => void, selectedId: string | null) => void
}) {
  const selection = useWorkspaceSelection({
    orch: props.orch,
    tasks: props.tasks,
    narrow: false,
    focusWorkspace: () => {},
    kv: KV,
  })
  props.onReady(selection.selectTask, selection.selectedId)
  return null
}

describe("selectTask on a fresh home", () => {
  it("re-selecting the fallback-selected task still publishes it as active", async () => {
    process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-lastactive-"))
    const activeCell = createStateCell<string | null>(null)
    const { orch, published } = mockOrchestrator(activeCell)
    const tasks = [task("alpha"), task("bravo")]
    let selectTask: ((id: string) => void) | null = null
    let selectedId = null as string | null
    await renderComponent(
      <Probe
        orch={orch}
        tasks={tasks}
        onReady={(fn, sel) => {
          selectTask = fn
          selectedId = sel
        }}
      />,
      { width: 46, height: 10 },
    )
    await act(async () => {})
    expect(selectedId).toBe("alpha")
    expect(published).toEqual([])

    await act(async () => selectTask?.("alpha"))
    expect(published).toEqual(["alpha"])

    await act(async () => selectTask?.("alpha"))
    expect(published).toEqual(["alpha"])
  })
})
