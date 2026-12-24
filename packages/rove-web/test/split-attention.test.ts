import { describe, expect, test } from "bun:test"
import type { AttentionRow, SplitView, TabRow, TabStatus, TaskRow } from "rove-bridge/protocol"
import {
  EMPTY_SPLIT_ATTENTION,
  type PaneInput,
  acknowledgeSplitPane,
  collectPaneInputs,
  listPaneAlerts,
  nextPaneAlert,
  paneKey,
  reconcileSplitAttention,
  sortPaneAlerts,
  visiblePaneRing,
} from "../src/split/split-attention.ts"
import { tabAtMenu } from "../src/split/tab-at-menu.ts"

function status(patch: Partial<TabStatus>): TabStatus {
  return { kind: "idle", since: 0, alive: true, restored: false, tracked: true, ...patch }
}

function pane(patch: Partial<PaneInput> & Pick<PaneInput, "taskId" | "tabId" | "leafId">): PaneInput {
  return { focused: false, paneCount: 2, ...patch }
}

describe("split pane alert triggers and clearing", () => {
  test("unfocused split panes map permission_needed, error, and rate_limited to semantic tones", () => {
    const state = reconcileSplitAttention(
      EMPTY_SPLIT_ATTENTION,
      [
        pane({
          taskId: "t1",
          tabId: "tab-1",
          leafId: "leaf-1",
          status: status({ kind: "needs-input", state: "permission_needed", since: 200 }),
        }),
        pane({
          taskId: "t2",
          tabId: "tab-1",
          leafId: "leaf-1",
          status: status({ kind: "attention", reason: "error", state: "error", since: 150 }),
        }),
        pane({
          taskId: "t3",
          tabId: "tab-1",
          leafId: "leaf-1",
          status: status({
            kind: "attention",
            reason: "rate_limited",
            autoResumes: true,
            state: "rate_limited",
            since: 100,
          }),
        }),
        pane({
          taskId: "t4",
          tabId: "tab-1",
          leafId: "leaf-1",
          status: status({ kind: "attention", reason: "rate_limited", state: "rate_limited", since: 180 }),
        }),
      ],
      300,
    )
    const alerts = listPaneAlerts(state)
    expect(alerts.map((a) => [a.taskId, a.kind, a.tone])).toEqual([
      ["t1", "permission_needed", "warning"],
      ["t2", "error", "error"],
      ["t4", "error", "error"],
      ["t3", "rate_limited", "warning"],
    ])
    expect(alerts.every((a) => visiblePaneRing(a, false, 2) !== null)).toBe(true)
  })

  test("background running -> idle marks an unread accent completion alert, while steady idle does not", () => {
    const initialIdle = reconcileSplitAttention(
      EMPTY_SPLIT_ATTENTION,
      [pane({ taskId: "t1", tabId: "tab-1", leafId: "leaf-1", status: status({ kind: "idle", since: 10 }) })],
      100,
    )
    expect(listPaneAlerts(initialIdle)).toEqual([])

    const running = reconcileSplitAttention(
      initialIdle,
      [
        pane({
          taskId: "t1",
          tabId: "tab-1",
          leafId: "leaf-1",
          status: status({ kind: "running", state: "running", since: 200 }),
        }),
      ],
      200,
    )
    expect(listPaneAlerts(running)).toEqual([])

    const done = reconcileSplitAttention(
      running,
      [
        pane({
          taskId: "t1",
          tabId: "tab-1",
          leafId: "leaf-1",
          status: status({ kind: "idle", state: "idle", since: 350 }),
        }),
      ],
      350,
    )
    const [alert] = listPaneAlerts(done)
    expect(alert?.kind).toBe("completed")
    expect(alert?.tone).toBe("accent")
    expect(alert?.flashEpoch).toBe(1)

    const stillIdle = reconcileSplitAttention(
      done,
      [
        pane({
          taskId: "t1",
          tabId: "tab-1",
          leafId: "leaf-1",
          status: status({ kind: "idle", state: "idle", since: 350 }),
        }),
      ],
      400,
    )
    expect(listPaneAlerts(stillIdle)[0]?.flashEpoch).toBe(1)

    const runningAgain = reconcileSplitAttention(
      stillIdle,
      [
        pane({
          taskId: "t1",
          tabId: "tab-1",
          leafId: "leaf-1",
          status: status({ kind: "running", state: "running", since: 500 }),
        }),
      ],
      500,
    )
    expect(listPaneAlerts(runningAgain)).toEqual([])
  })

  test("single focused pane never raises or renders a redundant ring", () => {
    const singleRunning = reconcileSplitAttention(
      EMPTY_SPLIT_ATTENTION,
      [
        pane({
          taskId: "t1",
          tabId: "tab-1",
          leafId: "leaf-1",
          focused: true,
          paneCount: 1,
          status: status({ kind: "running", state: "running", since: 100 }),
        }),
      ],
      100,
    )
    const singleDone = reconcileSplitAttention(
      singleRunning,
      [
        pane({
          taskId: "t1",
          tabId: "tab-1",
          leafId: "leaf-1",
          focused: true,
          paneCount: 1,
          status: status({ kind: "idle", state: "idle", since: 200 }),
        }),
      ],
      200,
    )
    expect(listPaneAlerts(singleDone)).toEqual([])

    const singlePerm = reconcileSplitAttention(
      singleDone,
      [
        pane({
          taskId: "t1",
          tabId: "tab-1",
          leafId: "leaf-1",
          focused: true,
          paneCount: 1,
          status: status({ kind: "needs-input", state: "permission_needed", since: 300 }),
        }),
      ],
      300,
    )
    expect(listPaneAlerts(singlePerm)).toEqual([])

    const background = reconcileSplitAttention(
      EMPTY_SPLIT_ATTENTION,
      [
        pane({
          taskId: "t1",
          tabId: "tab-1",
          leafId: "leaf-1",
          focused: false,
          paneCount: 1,
          status: status({ kind: "needs-input", state: "permission_needed", since: 300 }),
        }),
      ],
      300,
    )
    const alert = listPaneAlerts(background)[0] ?? null
    expect(alert).not.toBeNull()
    expect(visiblePaneRing(alert, false, 1)).toBeNull()
    expect(visiblePaneRing(alert, true, 2)).toBeNull()
    expect(visiblePaneRing(alert, false, 2)).toEqual(alert)
  })

  test("focusing or acknowledging an alerted pane clears it and suppresses the same episode until a new one arrives", () => {
    const perm = status({ kind: "needs-input", state: "permission_needed", since: 500 })
    const alerted = reconcileSplitAttention(
      EMPTY_SPLIT_ATTENTION,
      [pane({ taskId: "t1", tabId: "tab-1", leafId: "leaf-1", focused: false, status: perm })],
      500,
    )
    expect(listPaneAlerts(alerted)).toHaveLength(1)
    expect(listPaneAlerts(alerted)[0]?.flashEpoch).toBe(1)

    const cleared = acknowledgeSplitPane(alerted, paneKey("t1", "tab-1", "leaf-1"))
    expect(listPaneAlerts(cleared)).toEqual([])

    const blurSameEpisode = reconcileSplitAttention(
      cleared,
      [pane({ taskId: "t1", tabId: "tab-1", leafId: "leaf-1", focused: false, status: perm })],
      600,
    )
    expect(listPaneAlerts(blurSameEpisode)).toEqual([])

    const newEpisode = reconcileSplitAttention(
      blurSameEpisode,
      [
        pane({
          taskId: "t1",
          tabId: "tab-1",
          leafId: "leaf-1",
          focused: false,
          status: status({ kind: "needs-input", state: "permission_needed", since: 900 }),
        }),
      ],
      900,
    )
    expect(listPaneAlerts(newEpisode)).toHaveLength(1)
    expect(listPaneAlerts(newEpisode)[0]?.flashEpoch).toBe(2)

    const focused = reconcileSplitAttention(
      newEpisode,
      [
        pane({
          taskId: "t1",
          tabId: "tab-1",
          leafId: "leaf-1",
          focused: true,
          status: status({ kind: "needs-input", state: "permission_needed", since: 900 }),
        }),
      ],
      950,
    )
    expect(listPaneAlerts(focused)).toEqual([])
  })
})

describe("priority ordering and cycling", () => {
  test("sorts permission_needed > error > rate_limited > completed and breaks ties by earliest timestamp", () => {
    const state = reconcileSplitAttention(
      EMPTY_SPLIT_ATTENTION,
      [
        pane({
          taskId: "done-late",
          tabId: "tab-1",
          leafId: "leaf-1",
          status: status({ kind: "unseen", since: 50 }),
        }),
        pane({
          taskId: "rate",
          tabId: "tab-1",
          leafId: "leaf-1",
          status: status({ kind: "attention", reason: "rate_limited", autoResumes: true, since: 20 }),
        }),
        pane({
          taskId: "err-2",
          tabId: "tab-1",
          leafId: "leaf-1",
          status: status({ kind: "attention", reason: "error", since: 300 }),
        }),
        pane({
          taskId: "err-1",
          tabId: "tab-1",
          leafId: "leaf-1",
          status: status({ kind: "attention", reason: "error", since: 100 }),
        }),
        pane({
          taskId: "perm",
          tabId: "tab-1",
          leafId: "leaf-1",
          status: status({ kind: "needs-input", state: "permission_needed", since: 999 }),
        }),
      ],
      1000,
    )
    const ordered = sortPaneAlerts(listPaneAlerts(state))
    expect(ordered.map((a) => a.taskId)).toEqual(["perm", "err-1", "err-2", "rate", "done-late"])
    expect(nextPaneAlert(ordered)?.taskId).toBe("perm")
    expect(nextPaneAlert(ordered, ordered[0]?.key)?.taskId).toBe("err-1")
    expect(nextPaneAlert(ordered, ordered[4]?.key)?.taskId).toBe("perm")
  })
})

describe("collectPaneInputs", () => {
  const split: SplitView = {
    root: {
      kind: "group",
      orientation: "row",
      children: [
        { kind: "leaf", id: "leaf-1", title: null, own: true },
        { kind: "leaf", id: "leaf-2", title: "tests", own: false },
      ],
    },
    activeLeafId: "leaf-2",
  }

  test("attaches tab status and attention to the own leaf and tracks active split focus", () => {
    const tasks = [
      {
        id: "t1",
        title: "Auth",
        label: "Auth",
        tabStatus: { "tab-1": status({ kind: "needs-input", state: "permission_needed", since: 100 }) },
      },
      {
        id: "t-archived",
        title: "Old",
        label: "Old",
        archived: true,
        tabStatus: { "tab-1": status({ kind: "attention", reason: "error", since: 50 }) },
      },
    ] as unknown as TaskRow[]
    const tabsByTask: Record<string, readonly TabRow[]> = {
      t1: [{ id: "tab-1", kind: "engine", title: null, engineName: "Claude", split } as unknown as TabRow],
    }
    const attention: AttentionRow[] = [
      { taskId: "t1", tabId: "tab-1", state: "permission_needed", unread: true, at: 100 },
    ]
    const inputs = collectPaneInputs({
      tasks,
      attention,
      tabsByTask,
      selection: { taskId: "t1", tabId: "tab-1" },
      activeLeafFor: () => "leaf-2",
      tabLabelOf: (tab) => tab.engineName ?? tab.id,
    })
    expect(inputs).toHaveLength(2)
    expect(inputs[0]).toMatchObject({
      taskId: "t1",
      tabId: "tab-1",
      leafId: "leaf-1",
      focused: false,
      paneCount: 2,
      paneLabel: "Claude",
      attentionState: "permission_needed",
    })
    expect(inputs[1]).toMatchObject({
      taskId: "t1",
      tabId: "tab-1",
      leafId: "leaf-2",
      focused: true,
      paneCount: 2,
      paneLabel: "tests",
    })
    expect(inputs[1]?.status).toBeUndefined()
  })

  test("puts a split pane's prompt on that pane, and only that pane is at a menu", () => {
    const task = {
      id: "t1",
      title: "Auth",
      label: "Auth",
      tabStatus: {
        "tab-1": status({ kind: "needs-input", state: "permission_needed", since: 100, pane: "leaf-2" }),
      },
    } as unknown as TaskRow
    const inputs = collectPaneInputs({
      tasks: [task],
      attention: [{ taskId: "t1", tabId: "tab-1", state: "permission_needed", pane: "leaf-2", unread: true, at: 100 }],
      tabsByTask: { t1: [{ id: "tab-1", kind: "engine", title: null, split } as unknown as TabRow] },
      selection: { taskId: null, tabId: null },
      activeLeafFor: () => "leaf-1",
      tabLabelOf: (tab) => tab.id,
    })
    expect(inputs.map((pane) => pane.attentionState)).toEqual([undefined, "permission_needed"])
    expect(inputs.map((pane) => pane.status?.kind)).toEqual([undefined, "needs-input"])
    expect(tabAtMenu(task, "tab-1", "leaf-1")).toBe(false)
    expect(tabAtMenu(task, "tab-1")).toBe(false)
    expect(tabAtMenu(task, "tab-1", "leaf-2")).toBe(true)
  })

  test("does not falsely mark the selected tab focused before its split layout loads", () => {
    const tasks = [
      {
        id: "t1",
        title: "Auth",
        label: "Auth",
        tabStatus: {
          "tab-1": status({
            kind: "attention",
            reason: "rate_limited",
            autoResumes: true,
            state: "rate_limited",
            since: 900,
          }),
        },
      },
    ] as unknown as TaskRow[]
    const beforeTabs = collectPaneInputs({
      tasks,
      attention: [],
      tabsByTask: {},
      selection: { taskId: "t1", tabId: "tab-1" },
      activeLeafFor: () => "leaf-2",
      tabLabelOf: (tab) => tab.engineName ?? tab.id,
    })
    const stateBefore = reconcileSplitAttention(EMPTY_SPLIT_ATTENTION, beforeTabs, 900)
    const afterTabs = collectPaneInputs({
      tasks,
      attention: [],
      tabsByTask: {
        t1: [{ id: "tab-1", kind: "engine", title: null, engineName: "Claude", split } as unknown as TabRow],
      },
      selection: { taskId: "t1", tabId: "tab-1" },
      activeLeafFor: () => "leaf-2",
      tabLabelOf: (tab) => tab.engineName ?? tab.id,
    })
    const stateAfter = reconcileSplitAttention(stateBefore, afterTabs, 910)
    expect(listPaneAlerts(stateAfter).map((a) => [a.leafId, a.kind])).toEqual([["leaf-1", "rate_limited"]])
  })
})
