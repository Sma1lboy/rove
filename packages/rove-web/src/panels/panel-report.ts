import type { BridgeClient } from "../bridge.ts"
import { desktopBrowser } from "../browser/desktop-browser.ts"
import type { AppModel } from "../model.ts"
import { isNarrow, onNarrowChange } from "../shell/layout.ts"
import { newSession, page } from "../ui.ts"
import { isPanelPush, panelFields } from "./panel-contract.ts"
import { panelOpen } from "./panel-layout.ts"
import { applyPanelPush, focusDesktopBrowserTab, onPanelsChange, panelShown } from "./panel-state.ts"

export function watchPanel(model: AppModel, client: BridgeClient): void {
  model.viewingExtras = () => panelFields({ narrow: isNarrow(), panelOpen: panelShown(model.selection.get().taskId) })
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
    const show = (opts: { id: string; taskId?: string; panelKey?: string; url: string }) => {
      const targetTaskId = opts.taskId ?? model.selection.get().taskId
      if (!targetTaskId || !opts.url) return
      focusDesktopBrowserTab({ taskId: targetTaskId, desktopTabId: opts.id, panelKey: opts.panelKey, url: opts.url })
    }
    desktop.onHandoff((event) => {
      if (event.owner === "human") show(event)
    })
    desktop.onFocus((info) => show(info))
  }
}
