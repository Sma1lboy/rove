/** Layout: Tasks rail | workspace (tab strip + terminal) | Files, over a one-line status footer, like the TUI. */

import type { PhoneBarSlotData, SlotShellData } from "@sma1lboy/rove-core/theme/package/index.ts"
import { type CSSProperties, useEffect, useState } from "react"
import { backSwiping } from "./back-swipe.ts"
import { ConnectScreen } from "./connect-view.tsx"
import { useDaemonHealth } from "./daemon-health.tsx"
import { DocumentTitle } from "./document-title.tsx"
import { useEscapeInterrupt } from "./esc-interrupt.ts"
import { t, useLocale } from "./i18n/index.ts"
import { InboxDialog } from "./inbox-view.tsx"
import {
  CELL_PX,
  MIN_WORKSPACE_WIDTH,
  backToTasks,
  enterWorkspace,
  narrowPane,
  surfaceFor,
  useNarrow,
} from "./layout.ts"
import { maybeAskLegacyAdopt } from "./legacy-adopt-prompt.tsx"
import { LoginScreen } from "./login-view.tsx"
import { passwordLoginOn } from "./login.ts"
import { type AppModel, selectedRow } from "./model.ts"
import { startNewUngrouped } from "./new-session-view.tsx"
import { Overlays } from "./overlays.tsx"
import { usePageNav } from "./pages-host.tsx"
import {
  type NarrowView,
  PANEL_MIN_PX,
  clampPanelWidth,
  narrowView,
  panelExpanded,
  panelWidth,
} from "./panel-layout.ts"
import { usePanelShown, useTaskPanel } from "./panel-state.ts"
import { usePluginChords } from "./plugin-keys.ts"
import { PrefixHud } from "./prefix-guide.tsx"
import { usePrefixLayer } from "./prefix.tsx"
import { usePrefsApply } from "./prefs-apply.ts"
import { resolveMode } from "./prefs-theme.ts"
import { setPref, usePrefs } from "./prefs.ts"
import { RailBar, VIEWS, showNarrowView, viewName } from "./rail-chrome.tsx"
import { RAIL_DEFAULT_PX, clampRailWidth, peekRail, railFolded, railPeek, railWidth } from "./rail-layout.ts"
import { useStatusFilter } from "./rail-status-filter.ts"
import { RailView } from "./rail-view.tsx"
import { SettingsDialog } from "./settings-view.tsx"
import { SidePanel } from "./side-panel.tsx"
import { useSkillStatus } from "./skill-status.ts"
import { StatusBar } from "./status-bar.tsx"
import { useStore } from "./store.ts"
import { ThemePackageBoundary, ThemePackageErrorBanner } from "./theme-package/boundaries.tsx"
import { SlotExtrasProvider, ThemeSlot } from "./theme-package/declarative.tsx"
import { packageView, showPackageView } from "./theme-package/package-view.ts"
import { PhoneBarData, PhoneSlot, ShellData, usePackageDraws } from "./theme-package/phone-slots.tsx"
import { useActiveThemePackage } from "./theme-package/runtime.ts"
import { dialog, layoutMoving, newSession, openNewSessionFromLink, page } from "./ui.ts"
import { PhoneBarHost } from "./ui/phone.tsx"
import { APP_SHELL, RAIL_PEEK_EDGE, appClass } from "./ui/shell.ts"
import { tpShellClass } from "./ui/theme-package.ts"
import { maybeAskToUpdate } from "./update-prompt.tsx"
import { checkForUpdate, maybeShowWhatsNew } from "./update-view.tsx"
import { useUserKeys } from "./user-keys.ts"
import { followTaskLinks } from "./web-push.ts"
import { useWorkspaceKeys } from "./workspace-keys.tsx"
import { Workspace } from "./workspace-view.tsx"

export function App({ model }: { model: AppModel }) {
  useLocale()
  const conn = useStore(model.client.conn)
  // Never connected and failing: most likely a stale or wrong link, so offer to replace it.
  if (conn.hello === null && conn.failures >= 2) return <RejectedScreen />
  return (
    <ThemePackageBoundary>
      <Shell model={model} />
    </ThemePackageBoundary>
  )
}

/** A stored token the bridge refuses: sign in again where the host has a password, else ask for the link. */
function RejectedScreen() {
  const [password, setPassword] = useState<boolean | null>(null)
  useEffect(() => {
    void passwordLoginOn().then(setPassword)
  }, [])
  if (password === null) return null
  return password ? <LoginScreen /> : <ConnectScreen failing />
}

function Shell({ model }: { model: AppModel }) {
  usePrefixLayer(model)
  const hello = useStore(model.client.conn).hello
  // Once per connection: the rail's update chip and the once-per-upgrade What's New.
  useEffect(() => {
    if (!hello) return
    maybeShowWhatsNew(model.client, hello.roveVersion)
    // A page left open for days still hears about a release: ask the registry again each hour.
    const check = () => void checkForUpdate(model.client).then(maybeAskToUpdate)
    check()
    const hourly = window.setInterval(check, 3_600_000)
    return () => window.clearInterval(hourly)
  }, [hello, model.client])
  // Rows an older Rove added by itself: asked once per page, like the TUI at launch.
  useEffect(() => {
    if (hello) void maybeAskLegacyAdopt(model)
  }, [hello, model])
  usePluginChords(model)
  useWorkspaceKeys(model)
  useEscapeInterrupt()
  useUserKeys(model.client)
  usePrefsApply(model)
  useDaemonHealth(model.client)
  useSkillStatus(model.client)
  // Narrow mode shows one panel: opening the composer or picking a task (rail, Inbox, a page, a menu)
  // brings it up; a page does so through `openPage`.
  useEffect(() => {
    model.onSelect = enterWorkspace
    const off = newSession.subscribe(() => {
      if (newSession.get() !== null) enterWorkspace()
    })
    openNewSessionFromLink()
    return off
  }, [model])
  // A push notification's click: `?task=` on a fresh page, a worker message on an open one.
  useEffect(() => followTaskLinks(model), [model])
  const selection = useStore(model.selection)
  const payload = useStore(model.tasks)
  const remote = useStore(model.remote)
  const narrow = useNarrow()
  const folded = useStore(railFolded)
  const peek = useStore(railPeek)
  const pinned = useStore(railWidth)
  const pane = useStore(narrowPane)
  const backing = useStore(backSwiping) === "app"
  const panelPinned = useStore(panelWidth)
  const panelWide = useStore(panelExpanded)
  const pageOn = useStore(page)
  const dragging = useStore(layoutMoving) === "drag"
  const composing = useStore(newSession) !== null
  // A task on a machine that answers opens like a local one; an unreachable one says where it lives.
  const reachable = remote.find((row) => row.id === selection.taskId && !row.machine?.stale)
  const task = selectedRow(payload, selection.taskId) ?? reachable ?? null
  const remoteTask = reachable ? undefined : remote.find((row) => row.id === selection.taskId)
  // The panel is open while the task has a column; a task whose panel was emptied leaves the column shut.
  const panelShown = usePanelShown(task?.id ?? null)
  const panelColumns = useTaskPanel(task?.id ?? "").columns.length
  const ownView = useStore(packageView)
  // The package's own full view is up: on a phone it is a pane like a page.
  const viewOn = usePackageDraws("package.view") && ownView !== null
  const surface = narrow ? surfaceFor(pane, !!task || !!remoteTask, pageOn !== null || composing || viewOn) : null
  // A phone on its list, a page or the composer shows no task: its waiting engine stays in the Inbox.
  useEffect(
    () => model.setTaskShown(surface === null || (surface === "content" && pageOn === null && !composing)),
    [model, surface, pageOn, composing],
  )
  const pack = useActiveThemePackage()
  const packFrame = pack?.manifest.layout?.frame
  const packRailWidth = pack?.manifest.layout?.railWidth
  // A package that draws the panel's frame keeps the column up for a local session, at its own width.
  const framed = pack?.manifest.slots?.["panel.frame"]?.component !== undefined && !!task
  const packPanelWidth = framed ? pack?.manifest.layout?.panelWidth : undefined
  const { prefs } = usePrefs()
  const statusFilter = useStatusFilter(payload?.tasks ?? [])
  const ownTabs = usePackageDraws("phone.tabs") && narrow
  // Another package's view names mean nothing to this one.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the package is the trigger
  useEffect(() => packageView.set(null), [pack?.id])
  const pages = usePageNav(model)
  const openPx = clampRailWidth(pinned ?? packRailWidth ?? RAIL_DEFAULT_PX)
  const panelWant = panelPinned ?? packPanelWidth ?? null
  const panelPx = panelWant === null ? null : clampPanelWidth(panelWant, folded ? 0 : openPx)
  // Unpinned, the panel is a share of what the rail leaves rather than a size of its own, so opening the rail
  // narrows the browser and the terminal together instead of crushing the terminal. The terminal keeps
  // `MIN_WORKSPACE_WIDTH` of that row.
  const share = Math.max(1, panelColumns)
  const autoW =
    `max(${PANEL_MIN_PX}px, min(calc((100% - var(--rail-w)) * ${share} / ${share + 2}), ` +
    `calc(100% - var(--rail-w) - ${MIN_WORKSPACE_WIDTH * CELL_PX}px)))`
  // The rail's contents keep a width of their own while the column is shut: folded, it floats at the default
  // width, since a width dragged for the docked column (often a narrow one) is not one picked for the overlay.
  const railVars = {
    "--rail-w": `${folded ? 0 : openPx}px`,
    "--rail-open-w": `${folded ? clampRailWidth(RAIL_DEFAULT_PX) : openPx}px`,
    "--panel-w": panelPx !== null ? `${panelPx}px` : autoW,
  } as CSSProperties
  const grid = (
    <div
      className={`${appClass({
        panel: (panelShown || framed) && (!!task || !!remoteTask) && !narrow,
        expanded: panelWide && (panelShown || framed) && !narrow,
        surface: surface && backing ? "back" : surface,
        folded: folded && !narrow,
        peek: folded && peek && !narrow,
        dragging,
      })} ${!narrow ? tpShellClass(packFrame) : ""}`}
      style={narrow ? undefined : railVars}
    >
      {/* A package's top bar carries the fold itself. */}
      {!narrow && <RailBar model={model} hidden={!!pack?.manifest.slots?.["shell.topBar"]?.component} />}
      {/* Folded, the page's left edge brings the rail back as a floating panel, and a click on it unfolds;
          leaving the edge without reaching the rail (out of the window, a quick flick) closes it again. */}
      {folded && !narrow && (
        <div
          className={RAIL_PEEK_EDGE}
          title={t("layout.railUnfold")}
          onMouseEnter={() => peekRail(true)}
          onMouseLeave={() => peekRail(false)}
          // Mouse only: the keyboard reaches the fold through the bar's button.
          onMouseUp={() => railFolded.set(false)}
        />
      )}
      <RailView model={model} narrow={narrow} />
      <Workspace model={model} narrow={narrow} />
      {/* One bar over both panels: the list's, the open page's, or none. A back swipe keeps the page's until it lands. */}
      {surface && !ownTabs && <PhoneBarHost show={surface === "sidebar" ? "list" : "page"} />}
      {!narrow && <SidePanel model={model} task={task} remoteHost={remoteTask?.machine?.label} />}
      <StatusBar model={model} narrow={narrow} />
      <Overlays />
      <PrefixHud model={model} />
      <DocumentTitle model={model} />
    </div>
  )
  const mode = resolveMode(prefs.themeMode, matchMedia("(prefers-color-scheme: dark)").matches)
  const shell: SlotShellData = {
    ...statusFilter,
    taskCount: (payload?.tasks.length ?? 0) + remote.length,
    selectedId: task?.id,
    selectedTitle: task?.label ?? "",
    railFolded: folded && !narrow,
    onToggleRail: () => railFolded.set(!folded),
    mode,
    onSetMode: (next) => void setPref(model.client, "themeMode", next),
    unreadCount: payload?.attention.filter((row) => row.unread).length ?? 0,
    pages,
    onNewSession: () => startNewUngrouped(),
    onOpenSettings: () => dialog.set(<SettingsDialog model={model} />),
    onOpenInbox: () => dialog.set(<InboxDialog model={model} />),
    packageView: ownView,
    onPackageView: showPackageView,
  }
  // A phone shows one pane at a time: what a package's own bars need to move between them.
  const view = useStore(narrowView)
  const phone: PhoneBarSlotData | null = narrow
    ? {
        ...shell,
        pane: surface === "sidebar" ? "list" : pageOn !== null || composing ? "page" : viewOn ? "view" : "session",
        title: pages.find((link) => link.active)?.label ?? (pageOn === null && !composing ? (task?.label ?? "") : ""),
        onShowList: backToTasks,
        onShowSession: () => {
          page.set(null)
          newSession.set(null)
          if (task) enterWorkspace()
        },
        views: VIEWS.map((kind) => ({ kind, title: viewName(kind) })),
        view,
        onShowView: (kind) => {
          if (!task || !(VIEWS as readonly string[]).includes(kind)) return
          packageView.set(null)
          showNarrowView(task.id, selection.tabId, kind as NarrowView)
          enterWorkspace()
        },
      }
    : null
  return (
    <SlotExtrasProvider model={model}>
      <ShellData value={shell}>
        <PhoneBarData value={phone}>
          <div className={APP_SHELL}>
            <ThemePackageErrorBanner
              client={model.client}
              onOpenSettings={() => dialog.set(<SettingsDialog model={model} section="appearance" />)}
            />
            {!narrow && <ThemeSlot slot="shell.topBar" data={shell} fallback={null} />}
            <PhoneSlot slot="phone.topBar" fallback={null} />
            <ThemeSlot
              slot="shell.frame"
              data={{ ...shell, panelOpen: (panelShown || framed) && !narrow, narrow }}
              fallback={grid}
            />
            {/* A package's own bottom bar sits under the page; Rove's floats over it. */}
            {ownTabs && <PhoneSlot slot="phone.tabs" fallback={null} />}
          </div>
        </PhoneBarData>
      </ShellData>
    </SlotExtrasProvider>
  )
}
