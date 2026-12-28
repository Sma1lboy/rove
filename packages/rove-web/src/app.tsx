import type { PhoneBarSlotData, SlotShellData } from "@sma1lboy/rove-core/theme/package/index.ts"
import { type CSSProperties, useEffect, useState } from "react"
import { watchChatConnectors } from "./connectors/chat-health.ts"
import { useDesktopMenu } from "./desktop/desktop-menu.ts"
import { followIosShell } from "./desktop/ios-widget.ts"
import { checkForUpdate, maybeShowWhatsNew } from "./desktop/update-view.tsx"
import { ModelsFrom } from "./engine-pick/ask-models.ts"
import { t, useLocale } from "./i18n/index.ts"
import { pendingCount } from "./inbox/inbox.ts"
import { useEscapeInterrupt } from "./keys/esc-interrupt.ts"
import { useModChords } from "./keys/mod-keys.ts"
import { PrefixHud } from "./keys/prefix-guide.tsx"
import { usePrefixLayer } from "./keys/prefix.tsx"
import { loadUserKeys } from "./keys/user-keys.ts"
import { useWorkspaceKeys } from "./keys/workspace-keys.tsx"
import { requireChunk } from "./lib/chunk-load.ts"
import { everyVisible } from "./lib/every-visible.ts"
import { type AppModel, selectedRow } from "./model.ts"
import { useHiddenPages, usePageNav } from "./mods/pages-host.tsx"
import { checkSkill } from "./mods/skill-status.ts"
import {
  type NarrowView,
  PANEL_BOT_PX,
  narrowView,
  panelDrag,
  panelExpanded,
  panelWidthCss,
} from "./panels/panel-layout.ts"
import { usePanelShown, useTaskPanel } from "./panels/panel-state.ts"
import { SidePanel } from "./panels/side-panel.tsx"
import { chatOnScreen, lastGroup, noteChatOpen } from "./rail/phone-return.ts"
import { RailBar, VIEWS, showNarrowView, viewName } from "./rail/rail-chrome.tsx"
import { RAIL_DEFAULT_PX, clampRailWidth, peekRail, railFolded, railPeek, railWidth } from "./rail/rail-layout.ts"
import { PhoneTabs } from "./rail/rail-phone.tsx"
import { useStatusFilter } from "./rail/rail-status-filter.ts"
import { RailView } from "./rail/rail-view.tsx"
import { passwordLoginOn } from "./relay/login.ts"
import { PairWaitScreen, usePairWait } from "./relay/pair-wait.tsx"
import { PairingPrompt } from "./relay/pairing-prompt.tsx"
import { relayed } from "./relay/relay-transport.ts"
import { askFromTerminal, followTaskLinks, startPush } from "./relay/web-push.ts"
import { showsView } from "./review/code-home.ts"
import { usePrefsApply } from "./settings/prefs-apply.ts"
import { resolveMode } from "./settings/prefs-theme.ts"
import { setPref, usePrefs } from "./settings/prefs.ts"
import { backSwiping } from "./shell/back/back-swipe.ts"
import { followSystemBack } from "./shell/back/system-back.ts"
import { scheduleIdle } from "./shell/boot/boot-cache.ts"
import { useDesktopSnapshot } from "./shell/boot/desktop-snapshot.ts"
import { LocaleNotice } from "./shell/boot/locale-notice.tsx"
import { useDaemonHealth } from "./shell/daemon-health.tsx"
import { DocumentTitle } from "./shell/document-title.tsx"
import {
  backToTasks,
  enterWorkspace,
  narrowPane,
  openSpaceFromLink,
  surfaceFor,
  taskOnScreen,
  useNarrow,
} from "./shell/layout.ts"
import {
  ConnectScreen,
  LoginScreen,
  PinnedPages,
  SettingsDialog,
  SpaceChecks,
  openInbox,
  openSettings,
  preloadViews,
} from "./shell/lazy-views.tsx"
import { Overlays } from "./shell/overlays.tsx"
import { StatusBar } from "./shell/status-bar.tsx"
import { Workspace } from "./shell/workspace-view.tsx"
import { useSelector, useStore } from "./store.ts"
import { preloadTerminal } from "./terminal/term-pool.ts"
import { ThemePackageBoundary, ThemePackageErrorBanner } from "./theme-package/boundaries.tsx"
import { SlotExtrasProvider, ThemeSlot } from "./theme-package/declarative.tsx"
import { packageView, showPackageView } from "./theme-package/package-view.ts"
import { PhoneBarData, PhoneSlot, ShellData, usePackageDraws } from "./theme-package/phone-slots.tsx"
import { useActiveThemePackage } from "./theme-package/runtime.ts"
import { leaveEarlierChat } from "./transcript/transcript-focus.ts"
import {
  botGroupFocus,
  dialog,
  dismissSessionAction,
  launchFocus,
  layoutMoving,
  newSession,
  openNewSessionFromLink,
  page,
  settingsAt,
  startNewUngrouped,
} from "./ui.ts"
import { tpShellClass } from "./ui/pages/theme-package.ts"
import { PhoneBarHost } from "./ui/phone/phone.tsx"
import { APP_SHELL, RAIL_PEEK_EDGE, appClass } from "./ui/shell/shell.ts"
import { followIosWidgets } from "./widgets/widget-feed.ts"

export function App({ model }: { model: AppModel }) {
  useLocale()
  const conn = useStore(model.client.conn)
  const wait = usePairWait(relayed && conn.hello === null)
  if (wait?.state === "pending") return <PairWaitScreen wait={wait} />
  if (conn.hello === null && conn.failures >= 2) return <RejectedScreen />
  return (
    <ThemePackageBoundary>
      <ModelsFrom.Provider value={model}>
        <Shell model={model} />
      </ModelsFrom.Provider>
    </ThemePackageBoundary>
  )
}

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
  useEffect(() => {
    if (!hello) return
    const check = () =>
      void requireChunk(import("./desktop/update-prompt.tsx")).then(({ maybeAskToUpdate }) =>
        checkForUpdate(model.client).then(maybeAskToUpdate),
      )
    const cancelIdle = scheduleIdle(() => {
      maybeShowWhatsNew(model.client, hello.roveVersion)
      check()
    }, 2000)
    const hourly = window.setInterval(check, 3_600_000)
    return () => {
      cancelIdle()
      window.clearInterval(hourly)
    }
  }, [hello, model.client])
  useEffect(() => {
    if (!hello) return
    preloadTerminal()
    preloadViews()
    return scheduleIdle(() => {
      void Promise.all([
        requireChunk(import("./sessions/legacy-adopt-prompt.tsx")),
        requireChunk(import("./relay/connect-nudge.tsx")),
      ]).then(([{ maybeAskLegacyAdopt }, { maybeNudgeConnectors }]) =>
        maybeAskLegacyAdopt(model).then(() => maybeNudgeConnectors(model)),
      )
    }, 2000)
  }, [hello, model])
  useEffect(() => {
    if (!hello) return
    const reload = () => void loadUserKeys(model.client)
    const cancelIdle = scheduleIdle(reload, 300)
    window.addEventListener("focus", reload)
    return () => {
      cancelIdle()
      window.removeEventListener("focus", reload)
    }
  }, [hello, model.client])
  useEffect(() => {
    let cancelIdle: (() => void) | null = null
    const off = model.client.onOpen(() => {
      cancelIdle?.()
      cancelIdle = scheduleIdle(() => void checkSkill(model.client), 1200)
    })
    const stop = everyVisible(30_000, () => void checkSkill(model.client))
    return () => {
      cancelIdle?.()
      off()
      stop()
    }
  }, [model.client])
  useEffect(() => watchChatConnectors(model.client), [model.client])
  useModChords(model)
  useWorkspaceKeys(model)
  useDesktopMenu(model)
  useDesktopSnapshot(model)
  useEscapeInterrupt()
  usePrefsApply(model)
  useDaemonHealth(model.client)
  useEffect(() => {
    model.onSelect = () => {
      leaveEarlierChat()
      enterWorkspace()
    }
    const off = newSession.subscribe(() => {
      if (newSession.get() !== null) {
        model.cancelPreparation()
        enterWorkspace()
      }
    })
    const disconnect = model.client.conn.subscribe(() => {
      if (model.client.conn.get().state === "retrying") dismissSessionAction()
    })
    openNewSessionFromLink()
    openSpaceFromLink()
    return () => {
      off()
      disconnect()
    }
  }, [model])
  useEffect(() => followTaskLinks(model), [model])
  useEffect(() => askFromTerminal(model), [model])
  useEffect(() => model.client.onOpen(() => void startPush(model.client).catch(() => undefined)), [model])
  useEffect(() => followIosShell(model), [model])
  useEffect(followSystemBack, [])
  useEffect(() => followIosWidgets(model.client, (id) => openSettings(model, "widgets", id)), [model])
  const selection = useStore(model.selection)
  const payload = useStore(model.tasks)
  const remote = useStore(model.remote)
  const narrow = useNarrow()
  const settingsOpen = useStore(settingsAt)
  const settingsOn = settingsOpen !== null && !narrow
  const folded = useStore(railFolded)
  useEffect(() => {
    if (!narrow || !settingsOpen) return
    settingsAt.set(null)
    dialog.set(<SettingsDialog model={model} section={settingsOpen.section} />)
  }, [narrow, settingsOpen, model])
  const peek = useStore(railPeek)
  const pinned = useStore(railWidth)
  const pane = useStore(narrowPane)
  const swiping = useStore(backSwiping)
  const backing = swiping === "app" || swiping === "covered"
  const panelDragged = useStore(panelDrag)
  const panelWide = useStore(panelExpanded)
  const pageOn = useStore(page)
  const dragging = useStore(layoutMoving) === "drag"
  const composing = useStore(newSession) !== null
  const preparing = useStore(model.preparing) !== null
  const reachable = remote.find((row) => row.id === selection.taskId && !row.machine?.stale)
  const task = selectedRow(payload, selection.taskId) ?? reachable ?? null
  const remoteTask = reachable ? undefined : remote.find((row) => row.id === selection.taskId)
  const panelShown = usePanelShown(task?.id ?? null)
  const taskPanel = useTaskPanel(task?.id ?? "")
  const sideCols = taskPanel.columns
  const panelColumns = sideCols.length
  const botOnly = panelColumns > 0 && sideCols.every((col) => col.kind === "bot")
  const ownView = useStore(packageView)
  const viewOn = usePackageDraws("package.view") && ownView !== null
  const surface = narrow
    ? surfaceFor(pane, !!task || !!remoteTask || preparing, pageOn !== null || composing || viewOn)
    : null
  const launching = useStore(launchFocus) !== null
  const covered = pageOn !== null || composing || settingsOn || viewOn || launching
  useEffect(() => model.setTaskShown(taskOnScreen(surface, covered, preparing)), [model, surface, covered, preparing])
  const groupOn = useStore(botGroupFocus)
  const shownId = (task ?? remoteTask)?.id ?? null
  const listed = payload !== null
  useEffect(() => {
    if (!narrow) return
    const chat = chatOnScreen({
      pane,
      page: pageOn,
      group: groupOn,
      composing,
      task: shownId,
      listed,
    })
    if (chat === "unknown") return
    noteChatOpen(chat)
    if (chat && "group" in chat) lastGroup.set(chat.group)
    else if (pane === "workspace" && pageOn === null && !composing && shownId !== null) lastGroup.set(null)
  }, [narrow, pane, pageOn, groupOn, composing, shownId, listed])
  const pack = useActiveThemePackage()
  const packFrame = pack?.manifest.layout?.frame
  const packRailWidth = pack?.manifest.layout?.railWidth
  const framed = pack?.manifest.slots?.["panel.frame"]?.component !== undefined && !!task
  const packPanelWidth = framed ? pack?.manifest.layout?.panelWidth : undefined
  const { prefs } = usePrefs()
  const statusFilter = useStatusFilter(payload?.tasks ?? [])
  const ownTabs = usePackageDraws("phone.tabs") && narrow
  // biome-ignore lint/correctness/useExhaustiveDependencies: the package is the trigger
  useEffect(() => packageView.set(null), [pack?.id])
  const pages = usePageNav(model)
  const hiddenPages = useHiddenPages(model)
  const unread = useSelector(model.tabs, (tabs) => pendingCount(payload, tabs))
  const openPx = clampRailWidth(pinned ?? packRailWidth ?? RAIL_DEFAULT_PX)
  const panelPinned = panelDragged && panelDragged.taskId === task?.id ? panelDragged.px : taskPanel.width
  const panelWant = panelPinned ?? packPanelWidth ?? (botOnly ? PANEL_BOT_PX : null)
  const share = Math.max(1, panelColumns)
  const railVars = {
    "--rail-w": folded ? "0px" : settingsOn ? `max(${openPx}px, calc(50% - ${380 - openPx / 2}px))` : `${openPx}px`,
    "--rail-open-w": `${folded ? clampRailWidth(RAIL_DEFAULT_PX) : openPx}px`,
    "--panel-w": panelWidthCss(panelWant ?? `calc((100% - var(--rail-w)) * ${share} / ${share + 2})`),
  } as CSSProperties
  const grid = (
    <div
      className={`${appClass({
        panel: (panelShown || framed) && (!!task || !!remoteTask) && !narrow && !settingsOn,
        expanded: panelWide && (panelShown || framed) && !narrow,
        surface: surface && backing ? "back" : surface,
        covered: swiping === "covered",
        folded: folded && !narrow,
        peek: folded && peek && !narrow,
        dragging,
        tabs: narrow && !ownTabs,
      })} ${!narrow ? tpShellClass(packFrame) : ""}`}
      style={narrow ? undefined : railVars}
    >
      {!narrow && (
        <RailBar
          model={model}
          hidden={(settingsOn && !folded) || !!pack?.manifest.slots?.["shell.topBar"]?.component}
        />
      )}
      {folded && !narrow && (
        <div
          className={RAIL_PEEK_EDGE}
          title={t("layout.railUnfold")}
          onMouseEnter={() => peekRail(true)}
          onMouseLeave={() => peekRail(false)}
          onMouseUp={() => railFolded.set(false)}
        />
      )}
      <RailView model={model} narrow={narrow} />
      <Workspace model={model} narrow={narrow} />
      {!narrow && <PinnedPages model={model} />}
      {surface && !ownTabs && <PhoneBarHost show={surface === "content" && !backing} />}
      {!narrow && !settingsOn && <SidePanel model={model} task={task} remote={remoteTask?.machine} />}
      <PrefixHud model={model} />
      <StatusBar model={model} narrow={narrow} />
      <Overlays />
      <PairingPrompt model={model} />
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
    unreadCount: unread,
    pages,
    onNewSession: () => startNewUngrouped(),
    onOpenSettings: () => openSettings(model),
    onOpenInbox: () => openInbox(model),
    packageView: ownView,
    onPackageView: showPackageView,
  }
  const view = useStore(narrowView)
  const phone: PhoneBarSlotData | null = narrow
    ? {
        ...shell,
        pane: surface === "sidebar" ? "list" : pageOn !== null || composing ? "page" : viewOn ? "view" : "session",
        title:
          [...pages, ...hiddenPages].find((link) => link.active)?.label ??
          (pageOn === null && !composing ? (task?.label ?? "") : ""),
        onShowList: backToTasks,
        onShowSession: () => {
          page.set(null)
          newSession.set(null)
          if (task) enterWorkspace()
        },
        views: VIEWS.filter((kind) => showsView(task, kind)).map((kind) => ({ kind, title: viewName(kind) })),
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
            <LocaleNotice />
            <SpaceChecks client={model.client} />
            <ThemePackageErrorBanner client={model.client} onOpenSettings={() => openSettings(model, "appearance")} />
            {!narrow && <ThemeSlot slot="shell.topBar" data={shell} fallback={null} />}
            <PhoneSlot slot="phone.topBar" fallback={null} />
            <ThemeSlot
              slot="shell.frame"
              data={{ ...shell, panelOpen: (panelShown || framed) && !narrow, narrow }}
              fallback={grid}
            />
            {ownTabs && <PhoneSlot slot="phone.tabs" fallback={null} />}
            {narrow && !ownTabs && <PhoneTabs model={model} />}
          </div>
        </PhoneBarData>
      </ShellData>
    </SlotExtrasProvider>
  )
}
