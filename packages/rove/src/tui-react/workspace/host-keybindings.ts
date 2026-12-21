import { useRenderer } from "@opentui/react"
import {
  type WorkspacePageState,
  nextFocusedPane,
  workspacePagesClosed,
} from "@sma1lboy/rove-client/keys/keybinding-gates.ts"
import { prefixAction } from "@sma1lboy/rove-client/keys/keymap-dispatch.ts"
import { restoreTerminal } from "@sma1lboy/rove-core/lib/pure/display/restore-terminal.ts"
import { redrawScreen } from "../../tui/lib/screen-refresh"
import { CommandPalette } from "../component/command-palette"
import { HelpDialog } from "../component/help-dialog"
import type { PaletteSearch } from "../component/palette-search"
import type { FocusContextValue, PaneId } from "../context/focus"
import { bindByIds } from "../context/keybindings"
import { useT } from "../i18n"
import { useBindings } from "../lib/keymap"
import { usePageEntries } from "../pages/registry"
import type { DialogContext } from "../ui/dialog"
import { DialogConfirm } from "../ui/dialog-confirm"
import { useModKeybindings } from "./hooks/use-mod-keybindings"
import type { HostPagesState } from "./host-pages"

export type WorkspaceKeybindingDeps = {
  focus: FocusContextValue
  dialog: DialogContext
  pages: HostPagesState
  filesPaneVisible?: boolean
  searchActive: boolean
  selectedId: string | null
  cursorTaskId: () => string | null
  openTaskWorktree: (id: string) => void
  createTask: () => void
  renameBranch: (id: string) => void
  cycleVendor: (id: string) => void
  toggleFiles: () => void
  jumpToNextAttention: () => void
  backToPreviousTask: () => void
  openInbox: () => void
  reportProblem?: () => void
  paletteSearch?: PaletteSearch
  enterMoveMode: () => void
  createPR: () => void
  createPRFor: (id: string) => void
  fixChecksFor: (id: string) => void
  syncBaseFor: (id: string) => void
  toggleSortMode: () => void
  refresh?: { readonly available: boolean; readonly run: () => void }
}

function buildGlobalWorkspaceBindings(
  deps: WorkspaceKeybindingDeps,
  pageEntries: ReturnType<typeof usePageEntries>,
  t: ReturnType<typeof useT>,
  cyclePane: (delta: 1 | -1) => void,
) {
  const { focus, dialog } = deps
  const targetTaskId = () => (focus.focused === "sidebar" ? deps.cursorTaskId() : null) ?? deps.selectedId
  return bindByIds({
    "help.open": prefixAction(() => HelpDialog.show(dialog, focus.focused)),
    "palette.open": prefixAction(() =>
      CommandPalette.show(dialog, deps.paletteSearch, [
        ...(deps.reportProblem
          ? [{ id: "feedback.report", name: t("help.reportProblem"), run: deps.reportProblem }]
          : []),
      ]),
    ),
    "focus.previous": prefixAction(() => cyclePane(-1)),
    "focus.next": prefixAction(() => cyclePane(1)),
    "workspace.filesToggle": prefixAction(() => deps.toggleFiles()),
    "attention.next": prefixAction(() => deps.jumpToNextAttention()),
    "inbox.show": prefixAction(() => deps.openInbox()),
    "task.previous": prefixAction(() => deps.backToPreviousTask()),
    ...Object.fromEntries(
      pageEntries.flatMap((page) =>
        page.action ? [[page.action, prefixAction(() => deps.pages.openPage(page.id))]] : [],
      ),
    ),
    "task.moveMode": prefixAction(() => deps.enterMoveMode()),
    "settings.open": prefixAction(() => deps.pages.openSettings()),
    "files.createPR": prefixAction(() => {
      const row = focus.focused === "sidebar" ? deps.cursorTaskId() : null
      if (row !== null && row !== deps.selectedId) deps.createPRFor(row)
      else deps.createPR()
    }),
    "files.fixChecks": prefixAction(() => {
      const id = targetTaskId()
      if (id) deps.fixChecksFor(id)
    }),
    "files.syncBase": prefixAction(() => {
      const id = targetTaskId()
      if (id) deps.syncBaseFor(id)
    }),
    "task.openEditor": prefixAction(() => {
      const id = targetTaskId()
      if (id) deps.openTaskWorktree(id)
    }),
  })
}

export function useWorkspaceKeybindings(deps: WorkspaceKeybindingDeps): void {
  const pageEntries = usePageEntries()
  const { focus, dialog } = deps
  const t = useT()
  const renderer = useRenderer()

  function exitApp(): void {
    void restoreTerminal(renderer).then(() => process.exit(0))
  }

  async function quit(): Promise<void> {
    const ok = await DialogConfirm.show(
      dialog,
      t("workspace.quit.confirmTitle"),
      t("workspace.quit.confirmBody"),
      t("common.cancel"),
      t("workspace.quit.confirmLabel"),
    )
    if (ok) exitApp()
  }

  function cyclePane(delta: 1 | -1): void {
    const next = nextFocusedPane(focus.focused, delta, { filesVisible: deps.filesPaneVisible !== false })
    if (next) focus.setFocused(next as PaneId)
  }

  const pages: WorkspacePageState = {
    dialogOpen: deps.dialog.stack.length > 0,
    settingsOpen: deps.pages.settingsOpen,
    worktreesOpen: deps.pages.worktreesOpen,
    updateOpen: deps.pages.updateOpen,
  }
  const pagesClosed = workspacePagesClosed(pages)
  const sidebarActive = pagesClosed && focus.focused === "sidebar" && !deps.searchActive

  useBindings(() => ({
    enabled: pagesClosed,
    bindings: [...buildGlobalWorkspaceBindings(deps, pageEntries, t, cyclePane)],
  }))
  useBindings(() => ({
    enabled: !pages.dialogOpen && !pages.settingsOpen && !deps.searchActive,
    bindings: bindByIds({ "task.new.global": prefixAction(() => deps.createTask()) }),
  }))
  useBindings(() => ({
    enabled: pagesClosed && focus.focused !== "sidebar",
    bindings: bindByIds({ "focus.sidebar": prefixAction(() => focus.setFocused("sidebar")) }),
  }))
  useBindings(() => ({
    enabled: pagesClosed && deps.refresh?.available !== true,
    bindings: bindByIds({
      "view.redraw": prefixAction(() => {
        if (renderer) redrawScreen(renderer)
      }),
    }),
  }))
  useBindings(() => ({
    enabled: !pages.dialogOpen && deps.refresh?.available === true,
    bindings: bindByIds({ "app.refresh": prefixAction(() => deps.refresh?.run()) }),
  }))
  useBindings(() => ({
    enabled: sidebarActive,
    bindings: bindByIds({
      "app.quit": (_evt, slot) => {
        if (slot === 1) {
          exitApp()
          return
        }
        void quit()
      },
      "settings.open.sidebar": prefixAction(() => deps.pages.openSettings()),
      "worktrees.open.sidebar": prefixAction(() => deps.pages.openWorktrees()),
      "tasks.update": prefixAction(() => deps.pages.openUpdate()),
    }),
  }))
  useBindings(() => ({
    enabled: sidebarActive,
    bindings: bindByIds({
      "task.new": prefixAction(() => deps.createTask()),
      "tasks.openWorktree": () => {
        const id = deps.cursorTaskId()
        if (id) deps.openTaskWorktree(id)
      },
      "tasks.renameBranch": () => {
        const id = deps.cursorTaskId()
        if (id) deps.renameBranch(id)
      },
      "tasks.cycleEngine": () => {
        const id = deps.cursorTaskId()
        if (id) deps.cycleVendor(id)
      },
      "tasks.focusEngine": prefixAction(() => focus.setFocused("workspace")),
      "sidebar.sort": prefixAction(() => deps.toggleSortMode()),
    }),
  }))
  useModKeybindings(pagesClosed)
}
