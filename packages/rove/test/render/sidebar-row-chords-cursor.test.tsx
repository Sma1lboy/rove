/** @jsxImportSource @opentui/react */
import { expect, test } from "bun:test"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { useRef } from "react"
import { useFocus } from "../../src/tui-react/context/focus"
import { SidebarTree } from "../../src/tui-react/panes/sidebar/SidebarTree"
import { useDialog } from "../../src/tui-react/ui/dialog"
import { useWorkspaceKeybindings } from "../../src/tui-react/workspace/host-keybindings"
import type { HostPagesState } from "../../src/tui-react/workspace/host-pages"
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

const A = task("a")
const B = task("b")

function closedPages(): HostPagesState {
  const noop = () => {}
  return {
    nav: "terminal",
    setNav: noop,
    goToNav: noop,
    settingsOpen: false,
    openSettings: noop,
    closeSettings: noop,
    worktreesOpen: false,
    openWorktrees: noop,
    closeWorktrees: noop,
    updateOpen: false,
    openUpdate: noop,
    closeUpdate: noop,
    openPage: noop,
    closePage: noop,
    whatsNewFrom: null,
    closeWhatsNew: noop,
    welcome: null,
    closeWelcome: noop,
  }
}

type Spies = { renameBranch: string[]; cycleVendor: string[]; openTaskWorktree: string[] }

function ChordHost({ spies }: { spies: Spies }) {
  const focus = useFocus()
  const dialog = useDialog()
  const cursorTaskIdRef = useRef<() => string | null>(() => null)
  useWorkspaceKeybindings({
    focus,
    dialog,
    pages: closedPages(),
    searchActive: false,
    selectedId: A.id,
    cursorTaskId: () => cursorTaskIdRef.current(),
    openTaskWorktree: (id) => spies.openTaskWorktree.push(id),
    createTask: () => {},
    renameBranch: (id) => spies.renameBranch.push(id),
    cycleVendor: (id) => spies.cycleVendor.push(id),
    toggleFiles: () => {},
    jumpToNextAttention: () => {},
    backToPreviousTask: () => {},
    openInbox: () => {},
    enterMoveMode: () => {},
    createPR: () => {},
    createPRFor: () => {},
    fixChecksFor: () => {},
    syncBaseFor: () => {},
    toggleSortMode: () => {},
  })
  return (
    <SidebarTree
      tasks={[A, B]}
      selectedId={A.id}
      onSelect={() => {}}
      focused={focus.focused === "sidebar"}
      width={28}
      cursorTaskIdRef={cursorTaskIdRef}
    />
  )
}

test("b / v / o act on the row under the cursor after a j without enter", async () => {
  const spies: Spies = { renameBranch: [], cycleVendor: [], openTaskWorktree: [] }
  const { frame, mockInput } = await renderComponent(<ChordHost spies={spies} />, {
    width: 28,
    height: 20,
    providers: { focus: true, dialog: true },
  })
  const type = async (key: string): Promise<void> => {
    act(() => {
      mockInput.typeText(key)
    })
    await frame()
  }

  await type("b")
  expect(spies.renameBranch).toEqual([A.id])

  await type("j")
  await type("b")
  expect(spies.renameBranch).toEqual([A.id, B.id])

  await type("v")
  expect(spies.cycleVendor).toEqual([B.id])

  await type("o")
  expect(spies.openTaskWorktree).toEqual([B.id])
})
