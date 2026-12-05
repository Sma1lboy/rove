/** @jsxImportSource @opentui/react */

import type { TaskEngineState } from "@sma1lboy/rove-client/client/remote-orchestrator-payloads.ts"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { SectionId } from "@sma1lboy/rove-client/settings/model.ts"
import { isNarrowWidth, narrowSurface } from "@sma1lboy/rove-core/lib/narrow-mode.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { type ReactNode, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { WelcomeRequest } from "../../cli/welcome.ts"
import type { NewTaskDialogOptions, NewTaskInput } from "../../tui/component/new-task-dialog/state"
import { type SidebarNav, focusPaneForNav } from "../../tui/panes/sidebar/nav-core"
import type { FocusContextValue, PaneId } from "../context/focus"
import type { KVContext } from "../context/kv"
import { type PageEntry, usePageEntries } from "../pages/registry"
import type { DialogContext } from "../ui/dialog"
import { useLegacyAdoptPrompt } from "./legacy-adopt-prompt"
import { requestTabActivation } from "./terminal-tabs-shared"

const LazyNewTaskPage = lazy(() => import("../component/new-task-dialog").then((m) => ({ default: m.NewTaskPage })))
const LazySettingsDialog = lazy(() =>
  import("../component/settings-dialog").then((m) => ({ default: m.SettingsDialog })),
)
const LazyUpdatePage = lazy(() => import("../component/update-page").then((m) => ({ default: m.UpdatePage })))
const LazyWorktreesPage = lazy(() => import("../component/worktrees-page").then((m) => ({ default: m.WorktreesPage })))

interface HostPageState {
  readonly worktreesOpen: boolean
  readonly updateOpen: boolean
}

export interface BootDialogs {
  readonly whatsNewFrom?: string | null
  readonly welcome?: WelcomeRequest | null
}

export interface HostPagesState extends HostPageState {
  readonly whatsNewFrom: string | null
  readonly closeWhatsNew: () => void
  readonly welcome: WelcomeRequest | null
  readonly closeWelcome: () => void
  readonly nav: SidebarNav
  readonly setNav: (next: SidebarNav) => void
  readonly goToNav: (next: SidebarNav) => void
  readonly settingsOpen: boolean
  readonly settingsSection?: SectionId
  readonly openSettings: (section?: SectionId) => void
  readonly closeSettings: () => void
  readonly openWorktrees: () => void
  readonly closeWorktrees: () => void
  readonly openUpdate: () => void
  readonly closeUpdate: () => void
  readonly openPage: (id: string) => void
  readonly closePage: () => void
}

export function useHostPagesState(focus: FocusContextValue, opts: BootDialogs = {}): HostPagesState {
  const [whatsNewFrom, setWhatsNewFrom] = useState<string | null>(opts.whatsNewFrom ?? null)
  const closeWhatsNew = useCallback(() => setWhatsNewFrom(null), [])
  const [welcome, setWelcome] = useState<WelcomeRequest | null>(opts.welcome ?? null)
  const closeWelcome = useCallback(() => setWelcome(null), [])
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsSection, setSettingsSection] = useState<SectionId | undefined>(undefined)
  const [worktreesOpen, setWorktreesOpen] = useState(false)
  const [updateOpen, setUpdateOpen] = useState(false)
  const [nav, setNav] = useState<SidebarNav>("terminal")
  const goToNav = (next: SidebarNav): void => {
    setNav(next)
    focus.setFocused(focusPaneForNav(next))
  }
  return {
    nav,
    setNav,
    goToNav,
    settingsOpen,
    settingsSection,
    openSettings: (section) => {
      setSettingsSection(section)
      setSettingsOpen(true)
    },
    closeSettings: () => setSettingsOpen(false),
    worktreesOpen,
    openWorktrees: () => setWorktreesOpen(true),
    closeWorktrees: () => setWorktreesOpen(false),
    updateOpen,
    openUpdate: () => setUpdateOpen(true),
    closeUpdate: () => setUpdateOpen(false),
    openPage: goToNav,
    closePage: () => goToNav("terminal"),
    whatsNewFrom,
    closeWhatsNew,
    welcome,
    closeWelcome,
  }
}

const NEW_TASK_NAV = "new-task"

interface NewTaskRequest {
  readonly id: number
  readonly defaultRepo: string
  readonly savedRepos: readonly string[]
  readonly options: NewTaskDialogOptions
  readonly resolve: (value: NewTaskInput | undefined) => void
}

export interface NewTaskPageState {
  readonly request: NewTaskRequest | null
  readonly prompt: (
    defaultRepo: string,
    savedRepos: readonly string[],
    options: NewTaskDialogOptions,
  ) => Promise<NewTaskInput | undefined>
  readonly finish: (value: NewTaskInput | undefined) => void
}

export function useNewTaskPage(
  pages: Pick<HostPagesState, "nav" | "setNav" | "goToNav">,
  focusContent: () => void,
): NewTaskPageState {
  const [request, setRequest] = useState<NewTaskRequest | null>(null)
  const nextId = useRef(0)
  const open = request !== null
  // biome-ignore lint/correctness/useExhaustiveDependencies: focusContent is a fresh closure each render
  useEffect(() => {
    if (open) focusContent()
  }, [open])
  useEffect(() => {
    if (!request || pages.nav === NEW_TASK_NAV) return
    request.resolve(undefined)
    setRequest(null)
  }, [request, pages.nav])
  return {
    request,
    prompt: (defaultRepo, savedRepos, options) =>
      new Promise((resolve) => {
        request?.resolve(undefined)
        setRequest({ id: ++nextId.current, defaultRepo, savedRepos, options, resolve })
        pages.goToNav(NEW_TASK_NAV)
      }),
    finish: (value) => {
      request?.resolve(value)
      setRequest(null)
      if (value) pages.setNav("terminal")
      else pages.goToNav("terminal")
    },
  }
}

export interface HostPageDeps extends HostPageState {
  readonly newTask?: Pick<NewTaskPageState, "request" | "finish">
  readonly orchestrator: RemoteOrchestrator
  readonly selectedTask: Task | undefined
  readonly nav: SidebarNav
  readonly pages: readonly PageEntry[]
  readonly closeWorktrees: () => void
  readonly closePage: () => void
  readonly closeUpdate: () => void
  readonly activateTask: (taskId: string) => void
  readonly contentFocused: boolean
  readonly engineStates: ReadonlyMap<string, TaskEngineState>
}

export function renderFullWindowPage(deps: HostPageDeps): ReactNode | null {
  if (deps.worktreesOpen) {
    return (
      <Suspense fallback={null}>
        <LazyWorktreesPage orchestrator={deps.orchestrator} onClose={deps.closeWorktrees} />
      </Suspense>
    )
  }
  if (deps.updateOpen) {
    return (
      <Suspense fallback={null}>
        <LazyUpdatePage onClose={deps.closeUpdate} />
      </Suspense>
    )
  }
  return null
}

export function openTaskOnTab(closePage: () => void, activateTask: (taskId: string) => unknown) {
  return (taskId: string, tabId?: string): void => {
    closePage()
    void activateTask(taskId)
    if (tabId) requestTabActivation(taskId, tabId)
  }
}

export function renderContentPage(deps: HostPageDeps): ReactNode | null {
  const newTask = deps.newTask?.request
  if (newTask && deps.nav === NEW_TASK_NAV) {
    return (
      <Suspense fallback={null}>
        <LazyNewTaskPage
          key={newTask.id}
          defaultRepo={newTask.defaultRepo}
          savedRepos={newTask.savedRepos}
          options={newTask.options}
          focused={deps.contentFocused}
          onDone={deps.newTask.finish}
        />
      </Suspense>
    )
  }
  const Page = deps.pages.find((page) => page.id === deps.nav)?.component
  if (!Page) return null
  return (
    <Page
      orchestrator={deps.orchestrator}
      focused={deps.contentFocused}
      onClose={deps.closePage}
      onOpenTask={openTaskOnTab(deps.closePage, deps.activateTask)}
      selectedTask={deps.selectedTask}
      engineStates={deps.engineStates}
    />
  )
}

export interface UseHostPagesRenderOpts {
  orchestrator: RemoteOrchestrator
  pages: HostPagesState
  newTask?: NewTaskPageState
  focus: FocusContextValue
  dialog: DialogContext
  kv: KVContext
  dims: { width: number }
  selectedTask: Task | undefined
  activeTaskId: string | null
  tasks: readonly Task[]
  engineState: ReadonlyMap<string, TaskEngineState>
  activateTask: (taskId: string) => void
}

export interface UseHostPagesRenderResult {
  settingsPage: ReactNode | null
  fullWindowPage: ReactNode | null
  contentPage: ReactNode | null
  showSidebar: boolean
  showContent: boolean
  recentTask: Task | null
}

export function useHostPagesRender(opts: UseHostPagesRenderOpts): UseHostPagesRenderResult {
  const { orchestrator, pages, focus, dialog, kv, dims, selectedTask, activeTaskId, tasks, engineState, activateTask } =
    opts
  const { newTask } = opts
  const pageEntries = usePageEntries()
  useLegacyAdoptPrompt(orchestrator, {
    dialog,
    kv,
    blocked: pages.whatsNewFrom !== null || pages.welcome !== null,
    enterTask: activateTask,
  })

  const activePane: PaneId | null = dialog.stack.length > 0 ? null : focus.focused

  const pageDeps = useMemo<HostPageDeps>(
    () => ({
      orchestrator,
      selectedTask,
      nav: pages.nav,
      pages: pageEntries,
      worktreesOpen: pages.worktreesOpen,
      updateOpen: pages.updateOpen,
      newTask,
      closeWorktrees: pages.closeWorktrees,
      closePage: pages.closePage,
      closeUpdate: pages.closeUpdate,
      activateTask: (taskId: string) => void activateTask(taskId),
      engineStates: engineState,
      contentFocused: activePane === "workspace",
    }),
    [orchestrator, selectedTask, pages, newTask, pageEntries, engineState, activePane, activateTask],
  )

  const fullWindowPage = useMemo(() => renderFullWindowPage(pageDeps), [pageDeps])
  const contentPage = useMemo(() => renderContentPage(pageDeps), [pageDeps])

  const narrow = isNarrowWidth(dims.width)
  useEffect(() => {
    if (narrow && focus.focused === "files") focus.setFocused("workspace")
  }, [narrow, focus])
  const surface = narrow
    ? narrowSurface({
        focusedPane: focus.focused,
        hasSelection: selectedTask != null,
        hasOpenPage: contentPage != null,
      })
    : null
  const showSidebar = surface !== "content"
  const showContent = surface !== "sidebar"

  const recentTask = useMemo(
    () => (narrow ? tasks.find((task) => task.id === activeTaskId && !task.deletion) : null) ?? null,
    [narrow, tasks, activeTaskId],
  )

  const settingsPage = pages.settingsOpen ? (
    <box flexGrow={1} backgroundColor="transparent" paddingTop={1}>
      <Suspense fallback={null}>
        <LazySettingsDialog
          kv={kv}
          orchestrator={orchestrator}
          initialSection={pages.settingsSection}
          onCheckUpdate={() => {
            pages.closeSettings()
            pages.openUpdate()
          }}
          onClose={pages.closeSettings}
        />
      </Suspense>
    </box>
  ) : null

  return { settingsPage, fullWindowPage, contentPage, showSidebar, showContent, recentTask }
}
