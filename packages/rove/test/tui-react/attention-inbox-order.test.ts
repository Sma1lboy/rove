import type { AttentionInboxItem } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { ATTENTION_INBOX_STATES } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { describe, expect, test } from "vitest"
import {
  attentionInboxCounts,
  attentionInboxKey,
  inboxCountText,
  nextAttentionInboxTarget,
  partitionAttentionInboxAvailability,
  sortAttentionInbox,
  visitResolvedEpisodes,
} from "../../src/tui-react/workspace/inbox/attention-inbox-core"

const item = (
  taskId: string,
  tabId: string | null,
  state: AttentionInboxItem["state"],
  at: number,
): AttentionInboxItem => ({ taskId, tabId, state, unread: true, at })

describe("attention inbox ordering", () => {
  test("the number counts what waits for the person: a set of questions once, finished sessions as a dot", () => {
    const ask = (id: string, group?: string): AttentionInboxItem => ({
      ...item("a", null, "decision_needed", 1),
      detail: { gate: { id, question: "Ship it?", options: [], ...(group ? { group } : {}) } },
    })
    const done = item("b", null, "turn_complete", 2)
    const later = { ...item("c", null, "error", 3), later: true }
    const shown = (...items: AttentionInboxItem[]) => inboxCountText(attentionInboxCounts(items))
    expect(shown(item("a", null, "error", 1), item("d", null, "permission_needed", 2), done, later)).toBe("2")
    expect(shown(ask("g-1", "card"), ask("g-2", "card"), ask("g-3"))).toBe("2")
    expect(shown(done, later)).toBe("•")
    expect(shown(later)).toBe("0")
    expect(shown()).toBe("0")
  })

  test("blocked episodes come first, oldest-first inside each band", () => {
    const ordered = sortAttentionInbox(
      [
        item("b", "tab-1", "turn_complete", 10),
        item("a", "tab-2", "error", 9),
        item("a", "tab-1", "permission_needed", 11),
        item("b", "tab-2", "rate_limited", 8),
      ],
      ["a", "b"],
    )
    expect(ordered.map(attentionInboxKey)).toEqual(["a\u0000tab-1", "b\u0000tab-2", "a\u0000tab-2", "b\u0000tab-1"])
  })

  test("a NEWER blocked episode still outranks an older finished turn", () => {
    const ordered = sortAttentionInbox(
      [
        item("a", "tab-1", "turn_complete", 1),
        item("b", "tab-1", "turn_complete", 2),
        item("c", "tab-1", "turn_complete", 3),
        item("d", "tab-1", "permission_needed", 99),
      ],
      ["a", "b", "c", "d"],
    )
    expect(ordered.map(attentionInboxKey)).toEqual(["d\u0000tab-1", "a\u0000tab-1", "b\u0000tab-1", "c\u0000tab-1"])
  })

  test.each(ATTENTION_INBOX_STATES.filter((state) => state !== "turn_complete"))("%s bands as blocking", (state) => {
    const ordered = sortAttentionInbox(
      [item("a", "tab-1", "turn_complete", 1), item("b", "tab-1", state, 2)],
      ["a", "b"],
    )
    expect(ordered.map((entry) => entry.state)).toEqual([state, "turn_complete"])
  })

  test("a queue of one kind keeps its plain oldest-first order", () => {
    const ordered = sortAttentionInbox(
      [
        item("c", "tab-1", "turn_complete", 3),
        item("a", "tab-1", "turn_complete", 1),
        item("b", "tab-1", "turn_complete", 2),
      ],
      ["a", "b", "c"],
    )
    expect(ordered.map(attentionInboxKey)).toEqual(["a\u0000tab-1", "b\u0000tab-1", "c\u0000tab-1"])
  })

  test("breaks same-instant ties by task order for stability", () => {
    const first = item("a", "tab-1", "error", 5)
    const second = item("b", "tab-1", "turn_complete", 5)
    expect(sortAttentionInbox([second, first], ["a", "b"])).toEqual([first, second])
  })

  test("F7 cycles pending task and chat-tab episodes without removing them", () => {
    const items = [
      item("c", "tab-3", "permission_needed", 7),
      item("a", "tab-1", "error", 8),
      item("b", "tab-2", "turn_complete", 9),
    ]
    const target = nextAttentionInboxTarget(items, ["a", "b", "c"], { taskId: "a", tabId: "tab-1" })
    expect(target?.taskId).toBe("b")
    expect(items).toHaveLength(3)
  })

  test("returns the only current pending episode so F7 can resolve it", () => {
    const items = [item("a", "tab-1", "error", 8)]
    expect(nextAttentionInboxTarget(items, ["a"], { taskId: "a", tabId: "tab-1" })).toBe(items[0])
  })

  test("retains unavailable task episodes in the sorted list but skips them for F7", () => {
    const missing = item("deleted", null, "error", 8)
    const live = item("live", null, "turn_complete", 9)
    expect(sortAttentionInbox([missing, live], ["live"])).toContain(missing)
    expect(nextAttentionInboxTarget([missing, live], ["live"], { taskId: null, tabId: null })).toBe(live)
  })

  test("skips a retained episode whose chat tab has closed", () => {
    const closed = item("live", "closed", "error", 8)
    const open = item("live", "open", "turn_complete", 9)
    expect(
      nextAttentionInboxTarget(
        [closed, open],
        ["live"],
        { taskId: null, tabId: null },
        (candidate) => candidate.tabId === "open",
      ),
    ).toBe(open)
  })

  test("visiting a tab reads its exact episode plus the task-level one", () => {
    const exact = item("a", "tab-1", "turn_complete", 1)
    const otherTab = item("a", "tab-2", "error", 2)
    const taskLevel = item("a", null, "permission_needed", 3)
    const otherTask = item("b", "tab-1", "error", 4)
    const resolved = visitResolvedEpisodes([exact, otherTab, taskLevel, otherTask], {
      taskId: "a",
      tabId: "tab-1",
    })
    expect(resolved).toEqual([exact, taskLevel])
  })

  test("counts only available episodes for the always-visible Inbox header", () => {
    const available = item("live", null, "turn_complete", 1)
    const closedTab = item("live", "closed", "error", 2)
    const deleting = item("deleting", null, "permission_needed", 3)
    const deleted = item("deleted", null, "error", 4)
    const partitioned = partitionAttentionInboxAvailability(
      [available, closedTab, deleting, deleted],
      [
        { id: toTaskId("live"), deletion: undefined },
        {
          id: toTaskId("deleting"),
          deletion: { phase: "queued", force: false, requestedAt: "2026-07-15T00:00:00.000Z" },
        },
      ],
      (_taskId, tabId) => tabId === "open",
    )

    expect(partitioned.availableItems).toEqual([available])
    expect(partitioned.unavailableItems).toEqual([closedTab, deleting, deleted])
    expect(attentionInboxCounts(partitioned.availableItems)).toEqual({ pending: 0, finished: 1 })
  })
})
