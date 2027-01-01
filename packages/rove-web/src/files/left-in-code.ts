import { useEffect } from "react"
import { editorShown, fileViewKey, showSource, sourceShown } from "../artifacts/file-view-state.ts"
import { type BrowserTab, browserUrl, swapTabUrl } from "../browser/browser-tabs.ts"
import { filePath, isWebPage, sourceAddress } from "../browser/browser-url.ts"
import { editBrowserColumn } from "../panels/panel-state.ts"
import { useStore } from "../store.ts"

export function useLeftInCode(
  taskId: string,
  tab: BrowserTab,
  reader: { readonly taskId: string; readonly path: string } | null | undefined,
): void {
  const path = filePath(browserUrl(tab))
  const key = reader && path !== null && isWebPage(path) ? fileViewKey(reader.taskId, reader.path) : ""
  const inSource = useStore(sourceShown).has(key)
  const left = useStore(editorShown).has(key) || inSource
  useEffect(() => {
    if (!left || path === null) return
    showSource(key, false)
    editBrowserColumn(taskId, (col) => swapTabUrl(col, tab.id, sourceAddress(path)))
  }, [left, key, path, taskId, tab.id])
}
