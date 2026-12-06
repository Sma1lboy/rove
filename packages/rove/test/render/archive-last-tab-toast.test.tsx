/** @jsxImportSource @opentui/react */

import { afterAll, describe, expect, it } from "bun:test"
import { mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { generalRows, rowIndex } from "@sma1lboy/rove-client/settings/model.ts"
import {
  ARCHIVE_ON_LAST_TAB_CLOSE_KEY,
  shouldArchiveOnLastTabClose,
} from "@sma1lboy/rove-core/state/sidebar-archive.ts"
import { initialShellTabs } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { useEffect, useRef } from "react"
import { SettingsDialog } from "../../src/tui-react/component/settings-dialog"
import { ToastOverlay } from "../../src/tui-react/component/toast-overlay"
import { type KVContext, useKV } from "../../src/tui-react/context/kv"
import { useNotifications } from "../../src/tui-react/context/notifications"
import { useT } from "../../src/tui-react/i18n"
import { archiveTaskAction } from "../../src/tui-react/workspace/archive-task-action"
import { useTabClose } from "../../src/tui-react/workspace/use-tab-close"
import { act, renderComponent } from "./harness"

const savedHome = process.env.ROVE_HOME_DIR
afterAll(() => {
  if (savedHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = savedHome
})

interface Scenario {
  readonly flagOn: boolean
  readonly taskKind: "task" | "dir"
  readonly archiveCalls: unknown[][]
  readonly unarchived: string[]
}

function CloseLastTabHarness({ scenario }: { scenario: Scenario }) {
  const notif = useNotifications()
  const t = useT()
  const ran = useRef(false)
  const stateRef = useRef(initialShellTabs("/bin/zsh"))
  const propsRef = useRef({ taskId: "t1" })
  const updateRef = useRef((next: ReturnType<typeof initialShellTabs>) => {
    stateRef.current = next
  })
  const resumeTriedRef = useRef(new Set<string>())
  const tabClose = useTabClose({
    stateRef,
    propsRef,
    updateRef,
    active: stateRef.current.tabs[0]!,
    pinSession: (s) => s,
    bumpResetToken: () => {},
    resumeTriedRef,
    notifyCannotCloseLast: () => {},
    onLastTabClosed: () => {
      const stored = { [ARCHIVE_ON_LAST_TAB_CLOSE_KEY]: scenario.flagOn }
      if (!shouldArchiveOnLastTabClose(stored[ARCHIVE_ON_LAST_TAB_CLOSE_KEY], scenario.taskKind)) return
      void archiveTaskAction(
        {
          orchestrator: {
            archiveTask: async (...args: unknown[]) => {
              scenario.archiveCalls.push(args)
            },
          },
          confirmBusy: async () => true,
          notifyInfo: (title, opts) => notif.notify({ kind: "done", taskId: "", tabId: "", title, ...opts }),
          notifyError: (title) => notif.notify({ kind: "error", taskId: "", tabId: "", title }),
          onUnarchived: (id) => scenario.unarchived.push(id),
          t,
        },
        { id: toTaskId("t1"), title: "Fix the lamp" },
      )
    },
  })

  useEffect(() => {
    if (ran.current) return
    ran.current = true
    tabClose.closeActive()
  }, [tabClose])

  return <ToastOverlay />
}

describe("archive on last tab close toast", () => {
  it("archives a worktree session when enabled and clicking Undo restores it", async () => {
    const scenario: Scenario = { flagOn: true, taskKind: "task", archiveCalls: [], unarchived: [] }
    const { frame, mockMouse } = await renderComponent(<CloseLastTabHarness scenario={scenario} />, {
      width: 64,
      height: 12,
      providers: { notifications: true },
    })
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    const shown = await frame()
    expect(scenario.archiveCalls).toEqual([["t1", true, false, false]])
    expect(shown).toContain("Archived Fix the lamp")
    expect(shown).toContain("[ Undo ]")

    const lines = shown.split("\n")
    const undoRow = lines.findIndex((line) => line.includes("[ Undo ]"))
    const undoCol = lines[undoRow]!.indexOf("[ Undo ]") + 2
    await act(async () => {
      await mockMouse.click(undoCol, undoRow)
      await Promise.resolve()
      await Promise.resolve()
    })

    const afterUndo = await frame()
    expect(scenario.archiveCalls).toEqual([
      ["t1", true, false, false],
      ["t1", false, false, false],
    ])
    expect(scenario.unarchived).toEqual(["t1"])
    expect(afterUndo).toContain("Restored Fix the lamp")
    expect(afterUndo).not.toContain("[ Undo ]")
  })

  it("keeps today's behavior when the flag is off", async () => {
    const scenario: Scenario = { flagOn: false, taskKind: "task", archiveCalls: [], unarchived: [] }
    const { frame } = await renderComponent(<CloseLastTabHarness scenario={scenario} />, {
      width: 64,
      height: 12,
      providers: { notifications: true },
    })
    await act(async () => {
      await Promise.resolve()
    })

    const shown = await frame()
    expect(scenario.archiveCalls).toEqual([])
    expect(shown).not.toContain("Archived Fix the lamp")
  })

  it("leaves directory sessions alone even when the flag is on", async () => {
    const scenario: Scenario = { flagOn: true, taskKind: "dir", archiveCalls: [], unarchived: [] }
    const { frame } = await renderComponent(<CloseLastTabHarness scenario={scenario} />, {
      width: 64,
      height: 12,
      providers: { notifications: true },
    })
    await act(async () => {
      await Promise.resolve()
    })

    const shown = await frame()
    expect(scenario.archiveCalls).toEqual([])
    expect(shown).not.toContain("Archived Fix the lamp")
  })
})

describe("settings row for sidebar.archiveOnLastTabClose", () => {
  it("starts off and toggles persisted state on enter", async () => {
    const home = mkdtempSync(join(tmpdir(), "rove-archive-last-tab-"))
    process.env.ROVE_HOME_DIR = home
    let kv: KVContext | undefined
    function SettingsDriver() {
      kv = useKV()
      return <SettingsDialog kv={kv} onClose={() => {}} />
    }
    const { frame, mockInput } = await renderComponent(<SettingsDriver />, {
      width: 110,
      height: 110,
      providers: { kv: true, dialog: true },
    })
    const press = async (key: string): Promise<string> => {
      act(() => (key === "return" ? mockInput.pressEnter() : mockInput.pressKey(key)))
      return await frame()
    }
    const persisted = () => {
      act(() => kv?.flush())
      return JSON.parse(readFileSync(join(home, ".config", "rove", "state.json"), "utf8"))
    }

    const body = await press("l")
    expect(body).toContain("[ ] Archive on last tab")
    const target = rowIndex(generalRows(), "sidebar-archive-on-last-tab-close")
    for (let i = 0; i < target; i++) await press("j")

    await press("return")
    expect(await frame()).toContain("[x] Archive on last tab")
    expect(persisted()[ARCHIVE_ON_LAST_TAB_CLOSE_KEY]).toBe(true)

    await press("return")
    expect(await frame()).toContain("[ ] Archive on last tab")
    expect(persisted()[ARCHIVE_ON_LAST_TAB_CLOSE_KEY]).toBe(false)
  })
})
