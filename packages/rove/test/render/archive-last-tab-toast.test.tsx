/** @jsxImportSource @opentui/react */

import { afterAll, describe, expect, it } from "bun:test"
import { mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { generalRows, rowIndex } from "@sma1lboy/rove-client/settings/model.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import {
  ARCHIVE_ON_LAST_TAB_CLOSE_KEY,
  shouldArchiveOnLastTabClose,
} from "@sma1lboy/rove-core/state/sidebar/sidebar-archive.ts"
import { initialShellTabs } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { useEffect, useRef, useState } from "react"
import { SettingsDialog } from "../../src/tui-react/component/settings-dialog"
import { ToastOverlay } from "../../src/tui-react/component/toast-overlay"
import { type KVContext, useKV } from "../../src/tui-react/context/kv"
import { useNotifications } from "../../src/tui-react/context/notifications"
import { useT } from "../../src/tui-react/i18n"
import { useAccessor } from "../../src/tui-react/lib/use-accessor"
import { useDialog } from "../../src/tui-react/ui/dialog"
import { archiveTaskAction } from "../../src/tui-react/workspace/actions/archive-task-action"
import { useWorkspaceTaskActions } from "../../src/tui-react/workspace/actions/host-task-actions"
import { useHostNotifiers } from "../../src/tui-react/workspace/hooks/use-host-notifiers"
import { useWorkspaceSelection } from "../../src/tui-react/workspace/hooks/use-workspace-selection"
import { openTaskOnTab } from "../../src/tui-react/workspace/host-pages"
import { ShowWorkspace } from "../../src/tui-react/workspace/show-workspace"
import { useTabClose } from "../../src/tui-react/workspace/tabs/hooks/use-tab-close"
import { resetTabsSyncForTests } from "../../src/tui-react/workspace/tabs/tabs-sync"
import { setTaskTabs, tabsByTask } from "../../src/tui-react/workspace/tabs/terminal-tabs-shared"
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
              return {}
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
      ["t1", false, false, false, {}],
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

describe("Undo re-selects and reopens the archived session", () => {
  it("restores selection, closes the new-session page, and revives tabs after archive", async () => {
    resetTabsSyncForTests()
    const home = mkdtempSync(join(tmpdir(), "rove-undo-reopen-"))
    const worktree = mkdtempSync(join(tmpdir(), "rove-undo-wt-"))
    process.env.ROVE_HOME_DIR = home

    const initialTask: Task = {
      id: toTaskId("t1"),
      title: "Fix the lamp",
      repo: worktree,
      branch: "feat/lamp",
      worktreePath: worktree,
      kind: "task",
      status: "in_progress",
      createdAt: "2026-08-01T00:00:00.000Z",
      updatedAt: "2026-08-01T00:00:00.000Z",
    }
    const tasksCell = createStateCell<readonly Task[]>([initialTask])
    const activeCell = createStateCell<string | null>("t1")
    const emptyTabStates = createStateCell<ReadonlyMap<string, never>>(new Map<string, never>())
    const archiveCalls: unknown[][] = []
    const orch = {
      tasksSignal: () => tasksCell,
      activeTaskSignal: () => activeCell,
      engineTabStatesSignal: () => emptyTabStates,
      setActiveTask: async (id: string | null) => {
        activeCell.set(id)
      },
      reportUiEvent: () => {},
      rpc: { request: async () => ({ items: [] }) },
      ensureWorktree: async () => worktree,
      archiveTask: async (id: string, archived: boolean, force?: boolean, promote?: boolean) => {
        archiveCalls.push([id, archived, force, promote])
        tasksCell.update((list) => list.map((row) => (row.id === id ? { ...row, archived } : row)))
      },
    } as unknown as RemoteOrchestrator

    let closeLastTab: (() => void) | null = null
    const observed: { selected: string | null; nav: "terminal" | "new-task" } = { selected: null, nav: "terminal" }

    function HostWiringHarness() {
      const kv = useKV()
      const dialog = useDialog()
      const notif = useNotifications()
      const t = useT()
      const tasks = useAccessor(orch.tasksSignal())
      const [nav, setNav] = useState<"terminal" | "new-task">("terminal")
      const { notifyError, notifyInfo, notifyNeedsInput, notifyWorktreeGone } = useHostNotifiers({ notif, t })
      const selection = useWorkspaceSelection({
        orch,
        tasks,
        narrow: false,
        focusWorkspace: () => {},
        kv,
        notifyWorktreeGone,
        notifyError,
        onSelectedLeft: () => setNav("new-task"),
      })
      observed.selected = selection.selectedId
      observed.nav = nav
      const actions = useWorkspaceTaskActions({
        orchestrator: orch,
        tasks: () => tasks,
        dialog,
        notifyError,
        notifyInfo,
        notifyNeedsInput,
        onTaskUnarchived: (id) => openTaskOnTab(() => setNav("terminal"), selection.activateTask)(id),
        t,
        selectedId: () => selection.selectedId,
        setSelectedId: selection.setSelectedId,
        selectedTask: () => selection.selectedTask,
        activateTask: selection.activateTask,
        forgetTaskTabs: () => {},
        promptNewTask: async () => undefined,
      })

      const stateRef = useRef(initialShellTabs("/bin/zsh"))
      const propsRef = useRef({ taskId: "t1" })
      const updateRef = useRef((next: ReturnType<typeof initialShellTabs>) => {
        stateRef.current = next
        setTaskTabs("t1", next)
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
          if (shouldArchiveOnLastTabClose(kv.get(ARCHIVE_ON_LAST_TAB_CLOSE_KEY, false), "task")) {
            void actions.archiveTask("t1")
          }
        },
      })
      closeLastTab = () => tabClose.closeActive()

      const seededRef = useRef(false)
      useEffect(() => {
        if (seededRef.current) return
        seededRef.current = true
        kv.set(ARCHIVE_ON_LAST_TAB_CLOSE_KEY, true)
        setTaskTabs("t1", stateRef.current)
      }, [kv])

      return (
        <box flexDirection="column" flexGrow={1}>
          {nav === "new-task" ? (
            <text>NEW_SESSION_PAGE</text>
          ) : (
            <ShowWorkspace
              task={selection.selectedTask}
              worktree={selection.selectedTask?.worktreePath || null}
              orchestrator={orch}
              focused={false}
              onRequestFocus={() => {}}
              onEditorTabReady={() => {}}
              onEngineSendReady={() => {}}
              onEnginePasteReady={() => {}}
              onDiffTabReady={() => {}}
              onSpawnChild={() => {}}
              onQuickFork={() => {}}
            />
          )}
          <ToastOverlay />
        </box>
      )
    }

    const { frame, mockMouse } = await renderComponent(<HostWiringHarness />, {
      width: 72,
      height: 16,
      providers: { kv: true, dialog: true, notifications: true },
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(observed.selected).toBe("t1")
    expect(observed.nav).toBe("terminal")

    await act(async () => {
      closeLastTab?.()
      await Promise.resolve()
      await Promise.resolve()
    })

    const afterArchive = await frame()
    expect(archiveCalls).toEqual([["t1", true, false, false]])
    expect(observed.selected).toBeNull()
    expect(observed.nav).toBe("new-task")
    expect(tabsByTask.get("t1")?.tabs).toHaveLength(0)
    expect(afterArchive).toContain("NEW_SESSION_PAGE")
    expect(afterArchive).toContain("Archived Fix the lamp")
    expect(afterArchive).toContain("[ Undo ]")

    const lines = afterArchive.split("\n")
    const undoRow = lines.findIndex((line) => line.includes("[ Undo ]"))
    const undoCol = lines[undoRow]!.indexOf("[ Undo ]") + 2
    await act(async () => {
      await mockMouse.click(undoCol, undoRow)
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    const afterUndo = await frame()
    expect(archiveCalls).toEqual([
      ["t1", true, false, false],
      ["t1", false, false, false],
    ])
    expect(observed.nav).toBe("terminal")
    expect(observed.selected).toBe("t1")
    expect(tabsByTask.get("t1")?.tabs).toHaveLength(1)
    expect(afterUndo).toContain("Restored Fix the lamp")
    expect(afterUndo).not.toContain("Select a session with a worktree")
    expect(afterUndo).not.toContain("NEW_SESSION_PAGE")
  })
})
