/** @jsxImportSource @opentui/react */

import { describe, expect, it } from "bun:test"
import type { TabsState } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { useEffect, useRef } from "react"
import { ToastOverlay } from "../../src/tui-react/component/toast-overlay"
import { useKV } from "../../src/tui-react/context/kv"
import { useNotifications } from "../../src/tui-react/context/notifications"
import { useT } from "../../src/tui-react/i18n"
import { useTabClose } from "../../src/tui-react/workspace/tabs/hooks/use-tab-close"
import { offerReopenClosedTab } from "../../src/tui-react/workspace/tabs/tab-reopen-toast"
import { resetTabsSyncForTests } from "../../src/tui-react/workspace/tabs/tabs-sync"
import { setTaskTabs, tabsByTask } from "../../src/tui-react/workspace/tabs/terminal-tabs-shared"
import { act, renderComponent } from "./harness"

function twoChats(conversation: boolean): TabsState {
  return {
    tabs: [
      { kind: "engine", id: "tab-1", title: "Plan", ordinal: 1, vendor: "claude", sessionId: "s-1", spawned: true },
      {
        kind: "engine",
        id: "tab-2",
        title: "Fix the lamp",
        ordinal: 2,
        vendor: "claude",
        sessionId: "s-2",
        spawned: conversation,
      },
    ],
    activeId: "tab-2",
    nextOrdinal: 3,
  }
}

function CloseActiveHarness({ taskId, start }: { taskId: string; start: TabsState }) {
  const kv = useKV()
  const notif = useNotifications()
  const t = useT()
  const ran = useRef(false)
  const stateRef = useRef(start)
  const updateRef = useRef((next: TabsState) => {
    stateRef.current = setTaskTabs(taskId, next, stateRef.current)
  })
  const tabClose = useTabClose({
    stateRef,
    propsRef: useRef({ taskId }),
    updateRef,
    active: start.tabs[1]!,
    pinSession: (s) => s,
    bumpResetToken: () => {},
    resumeTriedRef: useRef(new Set<string>()),
    notifyCannotCloseLast: () => {},
    onActiveClosed: (closed, index) => offerReopenClosedTab({ notif, t, kv, taskId, vendor: "claude" }, closed, index),
  })

  useEffect(() => {
    if (ran.current) return
    ran.current = true
    setTaskTabs(taskId, start)
    tabClose.closeActive()
  }, [tabClose, start, taskId])

  return <ToastOverlay />
}

async function closeActiveTab(taskId: string, start: TabsState) {
  resetTabsSyncForTests()
  const rendered = await renderComponent(<CloseActiveHarness taskId={taskId} start={start} />, {
    width: 64,
    height: 12,
    providers: { kv: true, notifications: true },
  })
  await act(async () => {
    await Promise.resolve()
  })
  return rendered
}

describe("closing a tab with a conversation", () => {
  it("offers Undo, and Undo brings the conversation back in its old place", async () => {
    const { frame, mockMouse } = await closeActiveTab("t-undo", twoChats(true))
    expect(tabsByTask.get("t-undo")?.tabs.map((tab) => tab.id)).toEqual(["tab-1"])

    const shown = await frame()
    expect(shown).toContain("Closed Fix the lamp")
    const lines = shown.split("\n")
    const undoRow = lines.findIndex((line) => line.includes("[ Undo ]"))
    expect(undoRow).toBeGreaterThanOrEqual(0)
    await act(async () => {
      await mockMouse.click(lines[undoRow]!.indexOf("[ Undo ]") + 2, undoRow)
      await Promise.resolve()
    })

    const reopened = tabsByTask.get("t-undo")
    expect(reopened?.tabs.map((tab) => tab.id)).toEqual(["tab-1", "tab-3"])
    expect(reopened?.activeId).toBe("tab-3")
    expect(reopened?.tabs[1]).toMatchObject({ kind: "engine", title: "Fix the lamp", sessionId: "s-2", spawned: true })
    expect(await frame()).not.toContain("[ Undo ]")
  })

  it("stays quiet when the closed tab never started a conversation", async () => {
    const { frame } = await closeActiveTab("t-fresh", twoChats(false))
    expect(tabsByTask.get("t-fresh")?.tabs.map((tab) => tab.id)).toEqual(["tab-1"])
    expect(await frame()).not.toContain("Undo")
  })
})
