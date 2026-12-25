/** @jsxImportSource @opentui/react */

import { afterEach, expect, test } from "bun:test"
import type { BoxRenderable } from "@opentui/core"
import type { RowStatusTransport } from "@sma1lboy/rove-client/client/remote-orchestrator-row-status.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import type { DotLook } from "@sma1lboy/rove-core/lib/pure/display/status-dots.ts"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import type { RowStatusPayload } from "@sma1lboy/rove-daemon/daemon/stores/row-status-store.ts"
import type { RowStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"
import { useAccessor } from "../../src/tui-react/lib/use-accessor"
import { NO_MARKS, type TreeRowShared } from "../../src/tui-react/panes/sidebar/tree-row-shell"
import { WorktreeTreeRow } from "../../src/tui-react/panes/sidebar/tree-rows"
import {
  acceptRemoteActivity,
  attachRowStatusTransport,
  resetRowStatusForTests,
  useViewingReport,
} from "../../src/tui-react/workspace/sidebar/row-status-sync"
import { dotsGlyph, litDots } from "../../src/tui/lib/status-dots"
import { act, renderComponent, waitForFrameText } from "./harness"

const mark = (look: DotLook): string => dotsGlyph(litDots(look, 0))
const WORKING = Array.from({ length: 12 }, (_, tick) => dotsGlyph(litDots("working", tick * 100)))

const TASK: Task = {
  id: toTaskId("alpha"),
  title: "alpha",
  repo: "/repos/rove",
  branch: "feat/alpha",
  worktreePath: "/wt/alpha",
  kind: "task",
  status: "in_progress",
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z",
}

const NOW = Date.now()

function shared(): TreeRowShared {
  return {
    width: 30,
    rowEls: new Map<number, BoxRenderable>(),
    onPress: () => {},
    branchTick: 0,
  }
}

function seed(task: RowStatus): void {
  resetRowStatusForTests({ alpha: { task, tabs: {} } })
}

async function taskCell(task: Task = TASK): Promise<{ text: string; fg: number[] | undefined }> {
  const { spans } = await renderComponent(
    <WorktreeTreeRow rowId={task.id} flatIndex={0} task={task} shared={shared()} marks={NO_MARKS} />,
    { width: 30, height: 3 },
  )
  const label = task.title
  const line = (await spans()).lines.find((l) =>
    l.spans
      .map((s) => s.text)
      .join("")
      .includes(label),
  )
  const text = (line?.spans.map((s) => s.text).join("") ?? "").split(label)[1]?.trim().split(/\s+/).pop() ?? ""
  const cell = line?.spans.find((s) => text.length > 0 && s.text.includes(text))
  return { text, fg: cell?.fg?.toInts() }
}

async function statusCell(status: RowStatus): Promise<{ text: string; fg: number[] | undefined }> {
  seed(status)
  return await taskCell()
}

afterEach(() => resetRowStatusForTests())

test("a task row draws the daemon's status for its conversation", async () => {
  const running = await statusCell({ kind: "running", since: NOW, state: "running" })
  expect(WORKING).toContain(running.text)

  const asks = await statusCell({ kind: "needs-input", since: NOW, state: "permission_needed" })
  expect(asks.text).toBe(mark("waiting"))

  const limited = await statusCell({ kind: "attention", reason: "rate_limited", since: NOW })
  const paused = await statusCell({ kind: "attention", reason: "rate_limited", autoResumes: true, since: NOW })
  const errored = await statusCell({ kind: "attention", reason: "error", since: NOW })
  expect(limited.text).toBe(mark("error"))
  expect(limited.fg).toEqual(errored.fg)
  expect(paused.text).toBe(mark("paused"))
  expect(paused.fg).not.toEqual(asks.fg)
  expect(paused.fg).not.toEqual(errored.fg)
  expect(errored.text).toBe(mark("error"))

  const unseen = await statusCell({ kind: "unseen", since: NOW, state: "turn_complete" })
  expect(unseen.text).toBe(mark("done"))

  const idle = await statusCell({ kind: "idle", since: NOW, state: "turn_complete" })
  expect(idle.text).toBe("")
})

test("a migrated child draws the status of the parent's tab its conversation lives in", async () => {
  const alive = { alive: true, restored: false, tracked: true } as const
  resetRowStatusForTests({
    alpha: {
      task: { kind: "running", since: NOW },
      tabs: {
        "tab-1": { kind: "running", since: NOW, ...alive },
        "tab-2": { kind: "needs-input", since: NOW, ...alive },
      },
    },
    beta: { task: { kind: "idle", since: 0 }, tabs: {} },
  })
  const child: Task = {
    ...TASK,
    id: toTaskId("beta"),
    title: "child",
    parentTaskId: TASK.id,
    ptyAlias: { taskId: "alpha", tabId: "tab-2" },
  }
  expect((await taskCell(child)).text).toBe(mark("waiting"))
})

test("another machine's task row shows the status built from the hub's relayed tab readings", async () => {
  acceptRemoteActivity(
    new Map(),
    new Map([
      [
        "alpha",
        new Map([
          ["tab-1", { state: "running" as const, at: NOW }],
          ["tab-2", { state: "permission_needed" as const, at: NOW }],
        ]),
      ],
    ]),
  )
  expect((await taskCell()).text).toBe(mark("waiting"))
})

test("a task-level job spins the task row", async () => {
  seed({ kind: "busy", reason: "job", since: NOW })
  const { frame } = await renderComponent(
    <WorktreeTreeRow rowId="alpha" flatIndex={0} task={TASK} shared={shared()} marks={NO_MARKS} />,
    {
      width: 30,
      height: 3,
    },
  )
  const row = (await frame()).split("\n").find((line) => line.includes("alpha")) ?? ""
  expect(WORKING.some((frame) => row.includes(frame))).toBe(true)
})

const shownTab = createStateCell("tab-1")

function Viewer() {
  const tab = useAccessor(shownTab)
  useViewingReport("alpha", tab)
  return <text>{tab}</text>
}

test("switching tabs reports ui.viewing for the new tab, and leaving reports none", async () => {
  const viewing: [string | null, string | null | undefined][] = []
  const transport: RowStatusTransport = {
    list: async (): Promise<RowStatusPayload> => ({ tasks: {}, rev: 0 }),
    viewing: async (taskId, tabId) => {
      viewing.push([taskId, tabId])
    },
    ownerActive: async () => {},
    answered: async () => {},
    onChanged: () => () => {},
  }
  resetRowStatusForTests()
  attachRowStatusTransport(transport)
  shownTab.set("tab-1")
  const { frame, destroy } = await renderComponent(<Viewer />, { width: 20, height: 2 })
  await frame()
  await act(async () => shownTab.set("tab-2"))
  await waitForFrameText(async () => JSON.stringify(viewing), '["alpha","tab-2"]')
  expect(viewing).toEqual([
    ["alpha", "tab-1"],
    ["alpha", "tab-2"],
  ])
  destroy()
  expect(await waitForFrameText(async () => JSON.stringify(viewing.at(-1)), "[null,null]")).toBe("[null,null]")
})
