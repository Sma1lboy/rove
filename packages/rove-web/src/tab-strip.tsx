import { tabStripVisible } from "@sma1lboy/rove-core/state/tab-strip.ts"
import type { SessionHeaderSlotData, ThemePackageManifest } from "@sma1lboy/rove-core/theme/package/index.ts"
import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { PanelLauncher } from "./panel-launcher.tsx"
import { type NarrowView, narrowView } from "./panel-layout.ts"
import { PANEL_KINDS, type PanelKind } from "./panel-model.ts"
import { showPanel } from "./panel-state.ts"
import type { Mode } from "./prefs-theme.ts"
import { usePrefs } from "./prefs.ts"
import { VIEWS, showNarrowView } from "./rail-chrome.tsx"
import { stateOf } from "./rail-states.ts"
import { openMenu } from "./rail-view.tsx"
import { tabLabel } from "./rail.ts"
import { taskMenu } from "./row-actions.tsx"
import { useStore } from "./store.ts"
import { useMode } from "./task-colors.ts"
import { engineColorForPack } from "./theme-package/apply.ts"
import { ThemeSlot } from "./theme-package/declarative.tsx"
import { packageView, showPackageView } from "./theme-package/package-view.ts"
import { useActiveThemePackage } from "./theme-package/runtime.ts"
import { ownWorktree } from "./theme-package/slot-extras.ts"
import { tuckRare } from "./ui.ts"
import { TAB_STRIP } from "./ui/panel.ts"

/** The open task's tabs as a tablist; on a wide screen the buttons that open the side panel sit at its end. */
export function TabStrip({
  model,
  task,
  tabs,
  narrow,
}: { model: AppModel; task: TaskRow; tabs: readonly TabRow[]; narrow: boolean }) {
  const selection = useStore(model.selection)
  const { prefs } = usePrefs()
  const ownView = useStore(packageView)
  const pack = useActiveThemePackage()
  const mode = useMode()
  // `chat.tabStrip.mode` hides the session tabs (the rail tree lists them); the panel launcher stays.
  const hidden = !tabStripVisible(prefs.tabStrip, tabs.length)
  const defaultStrip = (
    <div className={TAB_STRIP} role="tablist">
      {tabs.map((tab, i) => (
        <button
          type="button"
          role="tab"
          key={tab.id}
          aria-selected={tab.id === selection.tabId}
          className={`group/tab flex items-center gap-1.5 whitespace-nowrap rounded-sm px-2.5 py-1 active:scale-97 motion-reduce:active:scale-none touch:select-none touch:touch-callout-none ${hidden ? "hidden" : ""} ${tab.id === selection.tabId ? "bg-inset text-ink" : "text-muted hover:bg-hover data-menu-open:bg-hover"}`}
          onClick={() => model.select(task.id, tab.id)}
          onContextMenu={(e) => openMenu(e, tuckRare(taskMenu(model, task, tab), t("menu.more")))}
        >
          <span className="text-subtle group-aria-selected/tab:text-accent">{i + 1}</span>
          {tabLabel(tab)}
        </button>
      ))}
      {!narrow && <PanelLauncher taskId={task.id} />}
    </div>
  )
  return (
    <ThemeSlot
      slot="session.header"
      data={sessionSlotData(model, task, tabs, selection.tabId, pack?.manifest, mode, narrow, ownView)}
      fallback={defaultStrip}
    />
  )
}

/** The open session as `session.header`, `session.body` and `session.footer` get it. */
export function sessionSlotData(
  model: AppModel,
  task: TaskRow,
  tabs: readonly TabRow[],
  tabId: string | null,
  manifest: ThemePackageManifest | undefined,
  mode: Mode,
  narrow: boolean,
  ownView: string | null,
): SessionHeaderSlotData {
  const activeTab = tabs.find((tab) => tab.id === tabId)
  return {
    taskId: task.id,
    title: task.label,
    branch: task.branch || undefined,
    repo: task.repo ? task.repo.split("/").pop() : undefined,
    worktree: ownWorktree(task),
    engineId: task.engine?.id ?? undefined,
    engineName: task.engine?.name,
    model: task.model,
    engineFamily: task.engine?.protocol,
    engineColor: engineColorForPack(manifest, task.engine, mode),
    statusKind: task.rowStatus?.kind ?? "idle",
    state: stateOf(task),
    views: PANEL_KINDS.map((kind) => ({ kind, title: t(`panel.${kind}`) })),
    tabs: tabs.map((tab) => ({ id: tab.id, label: tabLabel(tab), active: tab.id === tabId })),
    activeTab: activeTab ? tabLabel(activeTab) : undefined,
    tabCount: tabs.length,
    onSelectTab: (id) => model.select(task.id, id),
    narrow,
    packageView: ownView,
    onPackageView: showPackageView,
    view: narrow ? narrowView.get() : "terminal",
    onShowView: (kind) => {
      if (!(VIEWS as readonly string[]).includes(kind)) return
      if (!narrow) return kind === "terminal" ? undefined : showPanel(task.id, kind as PanelKind)
      packageView.set(null)
      showNarrowView(task.id, tabId, kind as NarrowView)
    },
  }
}
