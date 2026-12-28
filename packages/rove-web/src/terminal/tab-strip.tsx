import { tabStripVisible } from "@sma1lboy/rove-core/state/prefs/tab-strip.ts"
import type { SessionHeaderSlotData, ThemePackageManifest } from "@sma1lboy/rove-core/theme/package/index.ts"
import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { leaveField } from "../keys/esc-interrupt.ts"
import type { AppModel } from "../model.ts"
import { PanelLauncher } from "../panels/panel-launcher.tsx"
import { type NarrowView, narrowView } from "../panels/panel-layout.ts"
import { PANEL_KINDS, type PanelKind } from "../panels/panel-model.ts"
import { showPanel } from "../panels/panel-state.ts"
import { VIEWS, showNarrowView } from "../rail/rail-chrome.tsx"
import { stateOf } from "../rail/rail-states.ts"
import { tabLabel } from "../rail/rail.ts"
import { sessionTabMenu } from "../rail/row-actions.tsx"
import { ShareButton } from "../relay/share/share-button.tsx"
import { showsView } from "../review/code-home.ts"
import { useMode } from "../sessions/task-colors.ts"
import type { Mode } from "../settings/prefs-theme.ts"
import { usePrefs } from "../settings/prefs.ts"
import { PinButton } from "../spaces/pinned/pin-button.tsx"
import { useStore } from "../store.ts"
import { engineColorForPack } from "../theme-package/apply.ts"
import { ThemeSlot } from "../theme-package/declarative.tsx"
import { packageView, showPackageView } from "../theme-package/package-view.ts"
import { useActiveThemePackage } from "../theme-package/runtime.ts"
import { ownWorktree } from "../theme-package/slot-extras.ts"
import { openMenu } from "../ui.ts"
import { TAB_STRIP, TAB_STRIP_RIGHT } from "../ui/shell/panel.ts"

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
  const hidden = !tabStripVisible(prefs.tabStrip, tabs.length)
  const defaultStrip = (
    <div className={TAB_STRIP} role="tablist">
      {tabs.map((tab, i) => (
        <button
          type="button"
          role="tab"
          key={tab.id}
          aria-selected={tab.id === selection.tabId}
          className={`group/tab flex items-center gap-1 whitespace-nowrap rounded-control px-3 py-1 active:scale-97 motion-reduce:active:scale-none touch:select-none touch:touch-callout-none ${hidden ? "hidden" : ""} ${tab.id === selection.tabId ? "bg-inset text-ink" : "text-muted-foreground hover:bg-hover data-menu-open:bg-hover"}`}
          onClick={() => openTab(model, task.id, tab.id)}
          onContextMenu={(e) => openMenu(e, sessionTabMenu(model, task, tab, narrow))}
        >
          <span className="text-subtle group-aria-selected/tab:text-primary">{i + 1}</span>
          {tabLabel(tab)}
        </button>
      ))}
      {!narrow && (
        <div className={TAB_STRIP_RIGHT}>
          <PanelLauncher model={model} taskId={task.id} />
          <PinButton model={model} task={task} />
          <ShareButton model={model} task={task} />
        </div>
      )}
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

function openTab(model: AppModel, taskId: string, tabId: string): void {
  leaveField()
  model.select(taskId, tabId)
}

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
    views: PANEL_KINDS.filter((kind) => showsView(task, kind)).map((kind) => ({ kind, title: t(`panel.${kind}`) })),
    tabs: tabs.map((tab) => ({ id: tab.id, label: tabLabel(tab), active: tab.id === tabId })),
    activeTab: activeTab ? tabLabel(activeTab) : undefined,
    tabCount: tabs.length,
    onSelectTab: (id) => openTab(model, task.id, id),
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
