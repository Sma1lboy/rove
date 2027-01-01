import { type BrowserTab, browserUrl } from "../browser/browser-tabs.ts"
import { docOf, filePath, sourceOf } from "../browser/browser-url.ts"
import { columnOf } from "../panels/panel-model.ts"
import { useTaskPanel } from "../panels/panel-state.ts"

const shownUrl = (tabs: readonly BrowserTab[], active: string): string => {
  const tab = tabs.find((one) => one.id === active)
  return tab ? browserUrl(tab) : ""
}

export function useShownFile(taskId: string): { readonly file: string | null; readonly doc: string | null } {
  const column = columnOf(useTaskPanel(taskId), "browser")
  const url = column?.kind === "browser" ? shownUrl(column.tabs, column.active) : ""
  return { file: filePath(url) ?? sourceOf(url), doc: docOf(url) }
}
