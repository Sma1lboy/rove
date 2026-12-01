/** @jsxImportSource @opentui/react */
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { TaskEngineState } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { useFocus } from "../../src/tui-react/context/focus"
import { useKV } from "../../src/tui-react/context/kv"
import { SidebarTree } from "../../src/tui-react/panes/sidebar/SidebarTree"
import { type SidebarHostState, useSidebarHostState } from "../../src/tui-react/panes/sidebar/use-sidebar-host-state"
import { useDialog } from "../../src/tui-react/ui/dialog"
import { useWorkspaceKeybindings } from "../../src/tui-react/workspace/host-keybindings"
import type { HostPagesState } from "../../src/tui-react/workspace/host-pages"
import { act, renderComponent } from "./harness"

let previousHome: string | undefined

beforeAll(() => {
  previousHome = process.env.ROVE_HOME_DIR
})

beforeEach(() => {
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-sort-key-"))
  notices.length = 0
})

afterAll(() => {
  if (previousHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = previousHome
})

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

const OLDER = task("aaa", { title: "Zebra", updatedAt: "2026-08-01T00:00:00.000Z" })
const NEWER = task("zzz", { title: "Apple", updatedAt: "2026-08-20T00:00:00.000Z" })

const BLOCKED: ReadonlyMap<string, TaskEngineState> = new Map([
  [OLDER.id, { state: "permission_needed", at: Date.now() }],
])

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

let hostState: SidebarHostState | null = null
const notices: string[] = []

function SortHost() {
  const focus = useFocus()
  const dialog = useDialog()
  const kv = useKV()
  const host = useSidebarHostState({
    kv,
    tasks: [OLDER, NEWER],
    focusSidebar: () => {},
    notify: (message) => notices.push(message),
  })
  hostState = host
  const { sortMode, toggleSortMode } = host
  useWorkspaceKeybindings({
    focus,
    dialog,
    pages: closedPages(),
    searchActive: false,
    selectedId: OLDER.id,
    cursorTaskId: () => null,
    openTaskWorktree: () => {},
    createTask: () => {},
    renameBranch: () => {},
    cycleVendor: () => {},
    toggleFiles: () => {},
    jumpToNextAttention: () => {},
    backToPreviousTask: () => {},
    openInbox: () => {},
    enterMoveMode: () => {},
    createPR: () => {},
    createPRFor: () => {},
    fixChecksFor: () => {},
    syncBaseFor: () => {},
    toggleSortMode,
  })
  return (
    <SidebarTree
      tasks={[OLDER, NEWER]}
      selectedId={OLDER.id}
      onSelect={() => {}}
      focused={focus.focused === "sidebar"}
      sortMode={sortMode}
      engineState={BLOCKED}
      width={28}
    />
  )
}

function orderOf(frame: string): number {
  return frame.indexOf("Zebra") - frame.indexOf("Apple")
}

test("t cycles the sidebar through recent → attention → name → default", async () => {
  const { frame, mockInput } = await renderComponent(<SortHost />, {
    width: 28,
    height: 20,
    providers: { focus: true, dialog: true, kv: true },
  })
  const press = async (): Promise<number> => {
    act(() => {
      mockInput.typeText("t")
    })
    return orderOf(await frame())
  }

  expect(orderOf(await frame())).toBeGreaterThan(0)
  expect(await press()).toBeLessThan(0)
  expect(await press()).toBeGreaterThan(0)
  expect(await press()).toBeLessThan(0)
  expect(await press()).toBeGreaterThan(0)
})

test("entering move mode under recency switches to manual order and says so", async () => {
  const { frame } = await renderComponent(<SortHost />, {
    width: 28,
    height: 20,
    providers: { focus: true, dialog: true, kv: true },
  })
  expect(orderOf(await frame())).toBeGreaterThan(0)

  await act(async () => {
    hostState?.setMoveMode(true)
  })
  expect(orderOf(await frame())).toBeLessThan(0)
  expect(notices).toHaveLength(1)
})
