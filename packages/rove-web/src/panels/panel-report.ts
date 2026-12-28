import type { BridgeClient } from "../bridge.ts"
import { desktopBrowser, hasDesktopBrowser, setNativeTabTitle } from "../browser/desktop-browser.ts"
import { portHome } from "../browser/preview/port-home.ts"
import type { AppModel } from "../model.ts"
import { isNarrow, onNarrowChange } from "../shell/layout.ts"
import { newSession, page } from "../ui.ts"
import { isPanelPush, panelFields } from "./panel-contract.ts"
import { panelOpen } from "./panel-layout.ts"
import {
  applyPanelPush,
  closeDesktopBrowserTab,
  focusDesktopBrowserTab,
  onPanelsChange,
  panelShown,
  setActiveBrowserContext,
} from "./panel-state.ts"

export function watchPanel(model: AppModel, client: BridgeClient): void {
  model.viewingExtras = () => ({
    ...panelFields({ narrow: isNarrow(), panelOpen: panelShown(model.selection.get().taskId) }),
    ...(hasDesktopBrowser() ? { nativeBrowser: true } : {}),
  })
  const syncContext = () => {
    const { taskId } = model.selection.get()
    const row = [...(model.tasks.get()?.tasks ?? []), ...model.remote.get()].find((task) => task.id === taskId)
    setActiveBrowserContext(taskId, client.conn.get().hello?.host, portHome(row)?.machine)
  }
  syncContext()
  model.selection.subscribe(syncContext)
  client.conn.subscribe(syncContext)
  model.tasks.subscribe(syncContext)
  model.remote.subscribe(syncContext)
  const report = () => model.reportViewing()
  panelOpen.subscribe(report)
  onPanelsChange(report)
  newSession.subscribe(report)
  page.subscribe(report)
  onNarrowChange(report)
  client.on("panel", (data) => {
    if (isPanelPush(data)) applyPanelPush(data, model.selection.get().taskId)
  })
  const desktop = desktopBrowser()
  if (desktop) {
    type Shown = { id: string; taskId?: string; panelKey?: string; openerId?: string; url: string }
    const show = (opts: Shown, forceOpen: boolean, first = false) => {
      const hereTaskId = model.selection.get().taskId
      const targetTaskId = opts.taskId ?? hereTaskId
      if (!targetTaskId) return
      focusDesktopBrowserTab({
        taskId: targetTaskId,
        desktopTabId: opts.id,
        panelKey: opts.panelKey,
        ...(opts.openerId ? { place: { newTab: first, reuseSameOrigin: false } } : {}),
        url: opts.url,
        hereTaskId,
        forceOpen,
      })
    }
    desktop.onHandoff((event) => {
      if (event.owner === "human") show(event, true)
    })
    desktop.onFocus((info) => show(info, false))
    desktop.onReveal?.((info) => show(info, false, true))
    desktop.onClosed((payload) => closeDesktopBrowserTab(payload))
    desktop.onState((info) => {
      if (info.panelKey) setNativeTabTitle(info.panelKey, info.title)
    })
  }
}
