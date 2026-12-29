import type { IconName } from "@sma1lboy/rove-ui/icon.tsx"
import { type BrowserTab, browserHost, browserTabLabel, browserUrl } from "../browser/browser-tabs.ts"
import { browserPanelKey } from "../browser/desktop-browser.ts"
import { t } from "../i18n/index.ts"
import type { PanelKind } from "./panel-model.ts"

export const ICONS: Record<PanelKind, IconName> = {
  chat: "message-circle",
  files: "folder",
  diff: "file-diff",
  browser: "world",
  quota: "gauge",
  bot: "mood-smile",
}

export function labelFor(
  taskId: string,
  tab: BrowserTab,
  titles: Readonly<Record<string, string>>,
  duplicateHosts: ReadonlySet<string>,
): string {
  const url = browserUrl(tab)
  if (!url) return t("panel.browser")
  const title = titles[browserPanelKey(taskId, tab.id)]
  const host = browserHost(url)
  return browserTabLabel(url, title, duplicateHosts.has(host)) || t("panel.browser")
}
